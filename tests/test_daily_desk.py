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
    def test_reads_published_categories(self, urlopen):
        class Response:
            def __enter__(self):
                return self
            def __exit__(self, *_args):
                return False
            def read(self):
                return json.dumps([{"category": "World"}, {"category": "Business"}]).encode()

        urlopen.return_value = Response()
        self.assertEqual(
            daily_desk.beats_published_today("https://project.supabase.co", "service-key"),
            {"World", "Business"},
        )


if __name__ == "__main__":
    unittest.main()
