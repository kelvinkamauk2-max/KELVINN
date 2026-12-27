#!/usr/bin/env python3
"""Summarize read-only Lighthouse JSON reports without enforcing score thresholds."""

from __future__ import annotations

import argparse
import json
from pathlib import Path


CATEGORY_LABELS = {
    "performance": "Performance",
    "accessibility": "Accessibility",
    "best-practices": "Best Practices",
    "seo": "SEO",
}
METRIC_LABELS = {
    "first-contentful-paint": "First Contentful Paint",
    "largest-contentful-paint": "Largest Contentful Paint",
    "cumulative-layout-shift": "Cumulative Layout Shift",
    "total-blocking-time": "Total Blocking Time",
    "speed-index": "Speed Index",
}


def score_text(category: dict | None) -> str:
    if not isinstance(category, dict) or category.get("score") is None:
        return "—"
    return f"{round(float(category['score']) * 100)} / 100"


def metric_text(audit: dict | None) -> str:
    if not isinstance(audit, dict) or audit.get("numericValue") is None:
        return "—"
    value = float(audit["numericValue"])
    unit = audit.get("numericUnit", "")
    if unit == "millisecond":
        return f"{value / 1000:.2f} s"
    return f"{value:.3f}" if unit == "unitless" else f"{value:.0f} {unit}".strip()


def build_summary(reports: list[tuple[str, dict]]) -> str:
    lines = [
        "# IronTeal performance and SEO audit",
        "",
        "Read-only Lighthouse lab measurements. Scores and timings vary with network, runner load and third-party services; they are not real-user field data.",
        "",
        "| Page | Performance | Accessibility | Best Practices | SEO |",
        "|---|---:|---:|---:|---:|",
    ]
    for name, report in reports:
        categories = report.get("categories", {})
        values = [score_text(categories.get(key)) for key in CATEGORY_LABELS]
        lines.append(f"| {name} | " + " | ".join(values) + " |")

    lines.extend(["", "## Core loading metrics", ""])
    lines.append("| Page | " + " | ".join(METRIC_LABELS.values()) + " |")
    lines.append("|---|" + "|".join(["---:"] * len(METRIC_LABELS)) + "|")
    for name, report in reports:
        audits = report.get("audits", {})
        values = [metric_text(audits.get(key)) for key in METRIC_LABELS]
        lines.append(f"| {name} | " + " | ".join(values) + " |")

    lines.extend([
        "",
        "## Interpretation",
        "",
        "- These are controlled lab measurements, not a substitute for Chrome UX Report or real-user analytics.",
        "- Review the individual Lighthouse JSON reports for recommendations and diagnostic details.",
        "- This audit does not change website files, database records, authentication, subscribers, publishing, or deployment settings.",
        "",
    ])
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reports", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    reports = []
    for path in sorted(args.reports.glob("*.json")):
        with path.open(encoding="utf-8") as source:
            reports.append((path.stem, json.load(source)))
    if not reports:
        parser.error(f"No Lighthouse JSON reports found in {args.reports}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(build_summary(reports), encoding="utf-8")
    print(f"Wrote {args.output} from {len(reports)} report(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
