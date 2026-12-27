import importlib.util
import json
import os
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "publish-scheduled.py"
SPEC = importlib.util.spec_from_file_location("publish_scheduled", SCRIPT)
publish_scheduled = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(publish_scheduled)

STORY_ID = "00000000-0000-0000-0000-000000000099"
DUE_ROWS = [{"id": STORY_ID, "title": "Approved story"}]
PUBLISHED_ROWS = [{
    "id": STORY_ID,
    "status": "published",
    "published_at": "2026-12-26T10:00:00+00:00",
}]


class ScheduledPublisherTests(unittest.TestCase):
    def test_daily_news_keeps_0630_nairobi_schedule_and_matches_smoke_commit(self):
        workflow = (ROOT / ".github" / "workflows" / "daily-news.yml").read_text(encoding="utf-8")
        self.assertIn('cron: "30 3 * * *"', workflow)
        self.assertIn("gh workflow run cloudflare-live-smoke.yml", workflow)
        self.assertIn('python scripts/wait_for_cloudflare_smoke.py "$commit"', workflow)
        helper = (ROOT / "scripts" / "wait_for_cloudflare_smoke.py").read_text(encoding="utf-8")
        self.assertIn('"--event", "workflow_dispatch"', helper)
        self.assertIn('run.get("headSha") == commit_sha', helper)
        self.assertIn("GitHub Actions run lookup failed", helper)
        self.assertNotIn("gh run watch", workflow)

    def run_with_calls(self, side_effect):
        with patch.dict(os.environ, {"SUPABASE_SERVICE_KEY": "test-key"}), patch.object(
            publish_scheduled, "read_project_url",
            return_value="https://example.supabase.co"
        ), patch.object(publish_scheduled, "call", side_effect=side_effect) as mocked:
            result = publish_scheduled.main()
        return result, mocked

    def test_lost_patch_response_is_confirmed_by_readback(self):
        result, mocked = self.run_with_calls([
            (200, json.dumps(DUE_ROWS).encode("utf-8")),
            urllib.error.URLError("connection reset after commit"),
            (200, json.dumps(PUBLISHED_ROWS).encode("utf-8")),
        ])
        self.assertEqual(result, 0)
        self.assertEqual(mocked.call_count, 3)
        self.assertEqual(mocked.call_args_list[1].args[2], "PATCH")
        self.assertIn("status=eq.published", mocked.call_args_list[2].args[0])

    def test_update_without_published_readback_fails(self):
        result, mocked = self.run_with_calls([
            (200, json.dumps(DUE_ROWS).encode("utf-8")),
            (204, b""),
            (200, b"[]"),
        ])
        self.assertEqual(result, 1)
        self.assertEqual(mocked.call_count, 3)

    def test_no_due_stories_is_a_successful_noop(self):
        result, mocked = self.run_with_calls([
            (200, b"[]"),
        ])
        self.assertEqual(result, 0)
        self.assertEqual(mocked.call_count, 1)

    def test_missing_credentials_blocks_database_calls(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(
            publish_scheduled, "read_project_url",
            return_value="https://example.supabase.co"
        ), patch.object(publish_scheduled, "call") as mocked:
            result = publish_scheduled.main()
        self.assertEqual(result, 1)
        mocked.assert_not_called()


if __name__ == "__main__":
    unittest.main()
