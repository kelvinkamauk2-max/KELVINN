#!/usr/bin/env python3
"""Deterministic editorial structure checks for IronTeal research drafts.

This module is intentionally offline: it reads only the supplied Markdown and
never calls a provider, database, publishing API, or production service.
"""
import re
from collections import Counter


WORD_RE = re.compile(r"\b[\w’'-]+\b")
SENTENCE_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9“\"'])")
PLACEHOLDER_RE = re.compile(
    r"\[(?:your name|author name|insert[^\]]*)\]|"
    r"\b(?:TODO|TBD|lorem ipsum|untitled draft|insert headline|"
    r"as an AI language model)\b",
    re.I,
)
GENERIC_HEADLINE_RE = re.compile(
    r"^(?:headline|title)\s*[:\-–—]|^(?:breaking news|news update|"
    r"latest news|untitled|headline goes here)\b",
    re.I,
)


def _words(text):
    return len(WORD_RE.findall(text))


def _normalise(text):
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", "", text.lower())).strip()


def evaluate_article(raw):
    """Return a fail-closed set of deterministic article-quality findings."""
    reasons = []
    content = re.split(r"^\s*###\s+Sources\s*$", raw, maxsplit=1, flags=re.M)[0]
    content = re.split(r"^\s*\*Drafting notes\b", content, maxsplit=1, flags=re.M)[0]
    lines = content.splitlines()

    title_match = next((re.match(r"^#\s+(.+?)\s*$", line) for line in lines
                        if re.match(r"^#\s+(.+?)\s*$", line)), None)
    title = title_match.group(1).strip() if title_match else ""
    if len(title) < 12:
        reasons.append("missing or weak headline")
    elif GENERIC_HEADLINE_RE.search(title):
        reasons.append("headline contains a generic label or placeholder")
    if title and len(title) > 140:
        reasons.append("headline is longer than 140 characters")

    if PLACEHOLDER_RE.search(content):
        reasons.append("placeholder text detected")

    # Remove metadata and headings; only count actual prose in the article body.
    body_lines = []
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("# ") or stripped.startswith("## "):
            continue
        if stripped.startswith("**Dek:**") or re.match(r"^\*By .+\*$", stripped):
            continue
        body_lines.append(stripped)

    body = "\n".join(body_lines).strip()
    word_count = _words(body)
    if word_count < 600:
        reasons.append("article body is below the 600-word minimum (%d words)" % word_count)
    if word_count > 1300:
        reasons.append("article body exceeds the 1,300-word maximum (%d words)" % word_count)

    paragraphs = [
        p.strip() for p in re.split(r"\n\s*\n", content)
        if p.strip() and not p.strip().startswith(("# ", "## ", "**Dek:**", "*By "))
    ]
    paragraphs = [p for p in paragraphs if _words(p) >= 10]
    if len(paragraphs) < 4:
        reasons.append("article has fewer than four substantive prose paragraphs")

    subheads = re.findall(r"^##\s+(.+)$", content, re.M)
    if len(subheads) < 2:
        reasons.append("article has fewer than two section subheadings")

    # Exact repeated paragraphs and sentences are a useful signal of model loops.
    normalised_paragraphs = [_normalise(p) for p in paragraphs]
    duplicates = [p for p, count in Counter(normalised_paragraphs).items()
                  if p and count > 1]
    if duplicates:
        reasons.append("repeated prose paragraph detected")

    sentences = []
    for paragraph in paragraphs:
        sentences.extend(s.strip() for s in SENTENCE_RE.split(paragraph) if s.strip())
    substantive = [s for s in sentences if _words(s) >= 8]
    normalised_sentences = [_normalise(s) for s in substantive]
    repeated = sum(count - 1 for count in Counter(normalised_sentences).values()
                   if count > 1)
    if substantive and repeated / len(substantive) > 0.15:
        reasons.append("article contains excessive repeated sentences")

    if len(substantive) < 8:
        reasons.append("article contains too few complete substantive sentences")
    elif not re.search(r"[.!?][\"'’”)]?\s*$", paragraphs[-1]):
        reasons.append("final paragraph appears incomplete or truncated")

    cited_paragraphs = sum(bool(re.search(r"\[\d+\]", p)) for p in paragraphs)
    if paragraphs and cited_paragraphs / len(paragraphs) < 0.5:
        reasons.append("fewer than half of prose paragraphs contain source citations")

    if re.search(r"^\s*(?:[-*]\s+|\d+\.\s+)", body, re.M):
        reasons.append("article body contains list formatting instead of continuous prose")

    return {
        "passed": not reasons,
        "reasons": reasons,
        "word_count": word_count,
        "paragraph_count": len(paragraphs),
        "subheading_count": len(subheads),
        "sentence_count": len(substantive),
        "citation_paragraphs": cited_paragraphs,
    }
