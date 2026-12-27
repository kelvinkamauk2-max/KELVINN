import json
import sys
import tempfile
import unittest
from datetime import datetime as RealDateTime
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1] / "research-kit"
sys.path.insert(0, str(ROOT))
import daily_desk
import submit_story
import auto_publish_gate


TITLE = "A sufficiently descriptive newsroom headline"
BODY_MD = "This is a complete article paragraph with enough detail for publication. " * 8
BODY = submit_story.newsroom_body(BODY_MD)
AUTHOR_ID = "00000000-0000-0000-0000-000000000001"


def existing_row(status="submitted", body=BODY):
    return {
        "id": "00000000-0000-0000-0000-000000000099",
        "title": TITLE,
        "body": body,
        "category": "Technology",
        "status": status,
        "author_id": AUTHOR_ID,
    }


class ReviewedAutoblogDraftTests(unittest.TestCase):
    def test_two_corrected_stories_pass_the_fail_closed_editorial_gate(self):
        paths = [
            ROOT / "articles" / "2026-12-27-ai-agents-in-business-workflows.md",
            ROOT / "articles" / "2026-12-27-health-systems-and-the-cost-of-medicines.md",
        ]
        for path in paths:
            with self.subTest(story=path.name):
                result = auto_publish_gate.evaluate(path)
                self.assertTrue(result["passed"], result["reasons"])
                self.assertGreaterEqual(result["source_count"], 3)
                self.assertGreaterEqual(result["supported_claims"], 8)


class SubmissionSafeguardTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.draft = Path(self.tmp.name) / "draft.md"
        self.draft.write_text("# draft", encoding="utf-8")
        self.parse_patch = patch.object(
            submit_story, "parse_article",
            return_value=(TITLE, "A short dek", BODY_MD)
        )
        self.author_patch = patch.object(submit_story, "read_author", return_value="Test Reporter")
        self.cover_patch = patch.object(submit_story, "manifest_cover", return_value="")
        self.parse_patch.start()
        self.author_patch.start()
        self.cover_patch.start()

    def tearDown(self):
        self.parse_patch.stop()
        self.author_patch.stop()
        self.cover_patch.stop()
        self.tmp.cleanup()

    def test_retry_confirms_identical_existing_story_without_posting_again(self):
        with patch.object(submit_story, "request", return_value=(200, [existing_row()])) as req:
            ok, message = submit_story.submit_file(
                "https://example.supabase.co", "secret", AUTHOR_ID,
                str(self.draft), "Technology"
            )
        self.assertTrue(ok)
        self.assertIn("without creating a duplicate", message)
        self.assertEqual(req.call_count, 1)
        self.assertEqual(req.call_args.args[2].split("?")[0], "stories")

    def test_same_headline_with_different_body_is_a_conflict(self):
        row = existing_row(body="Different article text")
        with patch.object(submit_story, "request", return_value=(200, [row])) as req:
            ok, message = submit_story.submit_file(
                "https://example.supabase.co", "secret", AUTHOR_ID,
                str(self.draft), "Technology"
            )
        self.assertFalse(ok)
        self.assertIn("content or ownership differs", message)
        self.assertEqual(req.call_count, 1)

    def test_lost_post_response_is_confirmed_by_readback(self):
        with patch.object(submit_story, "request", side_effect=[
            (200, []),
            (0, "connection reset after request"),
            (200, [existing_row()]),
        ]) as req:
            ok, message = submit_story.submit_file(
                "https://example.supabase.co", "secret", AUTHOR_ID,
                str(self.draft), "Technology"
            )
        self.assertTrue(ok)
        self.assertIn("confirmed without creating a duplicate", message)
        self.assertEqual(req.call_count, 3)
        self.assertEqual(req.call_args_list[1].args[3], "POST")

    def test_successful_insert_is_not_reported_without_readback_confirmation(self):
        with patch.object(submit_story, "request", side_effect=[
            (200, []),
            (201, None),
            (200, []),
        ]):
            ok, message = submit_story.submit_file(
                "https://example.supabase.co", "secret", AUTHOR_ID,
                str(self.draft), "Technology"
            )
        self.assertFalse(ok)
        self.assertIn("read-back did not confirm", message)

    def test_auto_publish_does_not_promote_an_existing_submitted_story(self):
        with patch.object(submit_story, "request", return_value=(200, [existing_row()])):
            ok, message = submit_story.submit_file(
                "https://example.supabase.co", "secret", AUTHOR_ID,
                str(self.draft), "Technology", publish=True
            )
        self.assertFalse(ok)
        self.assertIn("was not promoted automatically", message)


class FakeResponse:
    def __init__(self, rows):
        self.rows = rows

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self):
        return json.dumps(self.rows).encode("utf-8")


class FixedDateTime:
    @staticmethod
    def now(tz=None):
        return RealDateTime(2026, 12, 26, 8, 0, tzinfo=tz)


class DailyBeatCoverageTests(unittest.TestCase):
    def test_published_submitted_and_approved_stories_cover_their_beats(self):
        responses = [
            [{"category": "World"}],
            [{"category": "Business"}],
            [{"category": "Arts"}],
            [{"category": "Health"}],
        ]
        with patch.object(daily_desk, "datetime", FixedDateTime), patch(
            "daily_desk.urllib.request.urlopen",
            side_effect=[FakeResponse(rows) for rows in responses],
        ) as opener:
            covered = daily_desk.beats_published_today(
                "https://example.supabase.co", "secret"
            )

        self.assertEqual(covered, {"World": 1, "Business": 1, "Arts": 1, "Health": 1})
        self.assertEqual(opener.call_count, 4)
        urls = [c.args[0].full_url for c in opener.call_args_list]
        self.assertTrue(any("status=eq.published" in url for url in urls))
        self.assertTrue(any("status=eq.submitted" in url for url in urls))
        self.assertTrue(any("status=eq.approved" in url and "scheduled_at=is.null" in url for url in urls))
        self.assertTrue(any("status=eq.approved" in url and "scheduled_at=gte." in url for url in urls))


if __name__ == "__main__":
    unittest.main()
