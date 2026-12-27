#!/usr/bin/env python3
"""Fail the daily-news quality gate only when the desk held extractive drafts."""

from __future__ import annotations

import re
import sys
from pathlib import Path


SUMMARY_PATTERN = re.compile(
    r"Daily desk:\s*target\s+\d+;\s*\d+\s+draft\(s\)\s+written,\s*"
    r"\d+\s+published,\s*\d+\s+sent to editorial review,\s*"
    r"(?P<held>\d+)\s+extractive draft\(s\)\s+held,\s*"
    r"\d+\s+failed submission\(s\)\.",
    re.IGNORECASE,
)


def extractive_drafts_held(log_text: str) -> int | None:
    """Return the largest explicit held-draft count, or None if no summary exists."""
    counts = [int(match.group("held")) for match in SUMMARY_PATTERN.finditer(log_text)]
    return max(counts) if counts else None


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1:
        print("Usage: check_daily_desk_quality.py PATH_TO_DESK_LOG", file=sys.stderr)
        return 2

    try:
        log_text = Path(args[0]).read_text(encoding="utf-8")
    except OSError as exc:
        print(f"Could not read daily desk log: {exc}", file=sys.stderr)
        return 2

    held = extractive_drafts_held(log_text)
    if held is None:
        print("No Daily desk summary found; the separate research-step outcome check remains authoritative.")
        return 0

    print(f"Daily desk reported {held} extractive draft(s) held.")
    if held > 0:
        print("::error title=Extractive drafts held::One or more stories were withheld because the writing model did not produce publishable prose.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
