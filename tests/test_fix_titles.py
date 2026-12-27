"""Regression tests for safe story-title cleanup."""
import importlib.util
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "fix-titles.py"
SPEC = importlib.util.spec_from_file_location("fix_titles", SCRIPT)
fix_titles = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fix_titles)


def test_strips_a_leading_markdown_heading_marker():
    assert fix_titles.clean("# Health Systems Confront Rising Costs") == "Health Systems Confront Rising Costs"


def test_strips_heading_marker_and_prompt_label():
    assert fix_titles.clean("## Headline: Health Systems Confront Rising Costs") == "Health Systems Confront Rising Costs"


def test_keeps_hashes_that_are_not_markdown_heading_markers():
    assert fix_titles.clean("#Health policy update") == "#Health policy update"


def test_existing_label_cleanup_still_works():
    assert fix_titles.clean("Headline: A newsroom update") == "A newsroom update"
