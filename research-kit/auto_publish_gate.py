#!/usr/bin/env python3
"""Fail-closed quality gate for AI-assisted newsroom drafts."""
import json
import re
from pathlib import Path
from urllib.parse import urlparse

from article_quality_engine import evaluate_article


def evaluate(article_path):
    path = Path(article_path)
    raw = path.read_text(encoding="utf-8")
    article = re.split(r"\n\s*---\s*\n\s*###\s+Sources\s*\n", raw, maxsplit=1)[0]
    reasons = []

    editorial = evaluate_article(raw)
    reasons.extend(editorial["reasons"])
    words = editorial["word_count"]

    title = re.search(r"^#\s+(.+)$", article, re.M)
    if not title or len(title.group(1).strip()) < 12:
        if "missing or weak headline" not in reasons:
            reasons.append("missing or weak headline")
    if re.search(r"\[(?:Your Name|Author Name)\]|TODO|Lorem ipsum|Untitled draft", article, re.I):
        if "placeholder text detected" not in reasons:
            reasons.append("placeholder text detected")
    if not re.search(r"^\*By .+\*$", article, re.M):
        reasons.append("missing byline")

    inline_citations = [int(n) for n in re.findall(r"\[(\d+)\]", article)]
    if len(inline_citations) < 5:
        reasons.append("insufficient inline source citations")

    source_section = re.split(r"^###\s+Sources\s*$", raw, maxsplit=1, flags=re.M)
    source_text = source_section[1] if len(source_section) == 2 else ""
    source_rows = re.findall(
        r"^\s*(\d+)\.\s+\[[^\]]+\]\((https://[^)\s]+)\)(.*)$",
        source_text, re.M)
    source_ids = {int(number) for number, _, _ in source_rows}
    usable_rows = [
        (int(number), url) for number, url, detail in source_rows
        if not re.search(r"fetch issue|little readable text|unreadable|HTTP Error",
                         detail, re.I)
    ]
    usable_ids = {number for number, _ in usable_rows}
    hosts = {
        urlparse(url).netloc.lower().removeprefix("www.")
        for _, url in usable_rows
        if urlparse(url).scheme == "https" and urlparse(url).netloc
    }
    if len(hosts) < 3:
        reasons.append(
            "fewer than three independently readable HTTPS source domains (%d)" % len(hosts)
        )
    if inline_citations and source_ids and not set(inline_citations).issubset(source_ids):
        reasons.append("inline citations refer to source numbers missing from the source list")
    if not source_ids:
        reasons.append("numbered HTTPS source list is missing or unreadable")

    check_path = path.parent.parent / "factcheck" / (path.stem + ".json")
    supported = 0
    try:
        check = json.loads(check_path.read_text(encoding="utf-8"))
        claims = check.get("claims")
        if not isinstance(claims, list) or not claims:
            reasons.append("claim-level fact-check is missing")
        else:
            unsupported = []
            for claim in claims:
                if not isinstance(claim, dict) or claim.get("status") != "supported":
                    unsupported.append(claim)
                    continue
                try:
                    source_number = int(claim.get("source"))
                except (TypeError, ValueError):
                    unsupported.append(claim)
                    continue
                if source_number not in usable_ids:
                    unsupported.append(claim)
            supported = len(claims) - len(unsupported)
            if unsupported:
                reasons.append(
                    "%d claim(s) are unsupported or lack a readable source-level verification"
                    % len(unsupported)
                )
        raw_report = check.get("raw_checker_output")
        if not isinstance(raw_report, str) or not raw_report.strip():
            reasons.append("fact-checker did not return a verifiable report")
        else:
            try:
                report = json.loads(raw_report)
                report_claims = report.get("claims")
                if not isinstance(report_claims, list) or len(report_claims) != len(claims or []):
                    reasons.append("raw fact-check report does not match the saved claim record")
            except (ValueError, AttributeError, TypeError):
                reasons.append("raw fact-check report is not valid structured JSON")
    except (OSError, ValueError, AttributeError):
        reasons.append("fact-check report is missing or unreadable")

    return {
        "passed": not reasons,
        "reasons": reasons,
        "word_count": words,
        "source_count": len(hosts),
        "supported_claims": supported,
        "paragraph_count": editorial["paragraph_count"],
        "subheading_count": editorial["subheading_count"],
    }
