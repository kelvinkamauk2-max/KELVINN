import json
import sys
import unittest
from unittest.mock import patch
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "research-kit"
sys.path.insert(0, str(ROOT))
import daily_desk


class PublishedBeatLookupTests(unittest.TestCase):
    def test_missing_credentials_fail_closed(self):
        with self.assertRaisesRegex(RuntimeError, "credentials are required"):
            daily_desk.beats_published_today("", "")

    @patch("daily_desk.urllib.request.urlopen", side_effect=OSError("network unavailable"))
    def test_database_lookup_failure_fails_closed(self, _urlopen):
        with self.assertRaisesRegex(RuntimeError, "automatic publication stopped"):
            daily_desk.beats_published_today("https://project.supabase.co", "service-key")

    @patch("daily_desk.urllib.request.urlopen")
    def test_reads_published_and_submitted_categories(self, urlopen):
        class Response:
            def __init__(self, rows):
                self.rows = rows
            def __enter__(self):
                return self
            def __exit__(self, *_args):
                return False
            def read(self):
                return json.dumps(self.rows).encode()

        urlopen.side_effect = [
            Response([{"category": "World"}, {"category": "Business"}]),
            Response([{"category": "Music"}, {"category": "Football"}]),
            Response([{"category": "Arts"}]),
            Response([{"category": "Health"}]),
        ]
        self.assertEqual(
            daily_desk.beats_published_today("https://project.supabase.co", "service-key"),
            {"World": 1, "Business": 1, "Music": 1, "Football": 1, "Arts": 1, "Health": 1},
        )
        requests = [call.args[0].full_url for call in urlopen.call_args_list]
        self.assertIn("status=eq.published", requests[0])
        self.assertIn("published_at=gte.", requests[0])
        self.assertIn("status=eq.submitted", requests[1])
        self.assertIn("created_at=gte.", requests[1])
        self.assertIn("status=eq.approved", requests[2])
        self.assertIn("scheduled_at=is.null", requests[2])
        self.assertIn("created_at=gte.", requests[2])
        self.assertIn("status=eq.approved", requests[3])
        self.assertIn("scheduled_at=gte.", requests[3])

    def test_failed_submission_does_not_advance_daily_target(self):
        covered = {"World": 2}
        self.assertEqual(
            daily_desk.reserve_accepted_story(False, "World", covered, 5), 5
        )
        self.assertEqual(covered, {"World": 2})

    def test_confirmed_submission_advances_daily_target_and_beat_count(self):
        covered = {"World": 2}
        self.assertEqual(
            daily_desk.reserve_accepted_story(True, "World", covered, 5), 6
        )
        self.assertEqual(covered, {"World": 3})

    def test_existing_duplicate_is_not_counted_as_a_new_story(self):
        self.assertFalse(daily_desk.is_new_story_submission(
            True, "The matching story already exists in the newsroom; confirmed without creating a duplicate."
        ))
        self.assertTrue(daily_desk.is_new_story_submission(
            True, "Research desk: submitted 'A new article' [World]. Confirmed."
        ))
        self.assertFalse(daily_desk.is_new_story_submission(
            False, "Submission failed."
        ))

    @patch("daily_desk.urllib.request.urlopen")
    def test_counts_multiple_articles_in_the_same_category(self, urlopen):
        class Response:
            def __init__(self, rows):
                self.rows = rows
            def __enter__(self):
                return self
            def __exit__(self, *_args):
                return False
            def read(self):
                return json.dumps(self.rows).encode()

        urlopen.side_effect = [
            Response([{"category": "World"}, {"category": "World"}]),
            Response([]), Response([]), Response([])
        ]
        counts = daily_desk.beats_published_today("https://project.supabase.co", "service-key")
        self.assertEqual(counts, {"World": 2})


if __name__ == "__main__":
    unittest.main()
