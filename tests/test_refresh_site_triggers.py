"""Ensure static story exports react to cover and title metadata updates."""
from pathlib import Path

WORKFLOW = Path(__file__).resolve().parents[1] / ".github" / "workflows" / "refresh-site.yml"


def test_refresh_site_runs_when_cover_manifest_or_title_repair_changes():
    text = WORKFLOW.read_text(encoding="utf-8")
    push = text.split("  push:", 1)[1].split("\npermissions:", 1)[0]
    assert '"covers.json"' in push
    assert '"scripts/fix-titles.py"' in push
    assert '"scripts/export-stories.js"' in push


def test_existing_refresh_schedule_is_preserved_without_new_schedules():
    text = WORKFLOW.read_text(encoding="utf-8")
    assert 'cron: "20 */2 * * *"' in text
    assert text.count("schedule:") == 1
    assert "workflow_run:" not in text
