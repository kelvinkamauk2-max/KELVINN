import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

from scripts.editorial_health import build_report, render


class EditorialHealthTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / "stories").mkdir()
        (self.root / "stories" / "story-1.html").write_text("<h1>Story</h1>", encoding="utf-8")
        (self.root / "news.json").write_text(json.dumps({
            "updated": "2026-12-26T11:45:00+00:00",
            "items": [
                {"headline": "A useful headline", "link": "https://example.com/story", "summary": "Summary"},
                {"headline": "Another headline", "link": "https://example.org/news", "summary": "Summary"}
            ],
            "report": {"feeds_ok": 10, "feeds_failed": []}
        }), encoding="utf-8")
        (self.root / "newsletter").mkdir()
        (self.root / "newsletter" / "2026-12-26.html").write_text("<h1>Daily edition</h1>", encoding="utf-8")
        self.now = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)
        (self.root / "feed.xml").write_text(
            '<rss><channel><item><title>Story</title><link>https://ironteal.pages.dev/stories/story-1.html</link></item></channel></rss>',
            encoding="utf-8"
        )
        (self.root / "covers.json").write_text(json.dumps({
            "story-story-1": {"url": "https://images.example/1.jpg", "creator": "A",
                        "license": "CC0", "landing": "https://images.example/source",
                        "provider": "Example"}
        }), encoding="utf-8")

    def tearDown(self):
        self.tmp.cleanup()

    def test_report_is_read_only_and_reports_healthy_bundle(self):
        before = {p.name: p.read_bytes() for p in self.root.iterdir() if p.is_file()}
        report = build_report(self.root, now=self.now)
        after = {p.name: p.read_bytes() for p in self.root.iterdir() if p.is_file()}
        self.assertEqual(before, after)
        self.assertEqual(report["overall"], "HEALTHY")
        self.assertEqual(report["metrics"]["headlines"], 2)
        self.assertIn("Editorial health", render(report))

    def test_missing_story_page_is_a_failure(self):
        (self.root / "stories" / "story-1.html").unlink()
        report = build_report(self.root)
        self.assertEqual(report["overall"], "ATTENTION")
        self.assertEqual(report["metrics"]["missing_story_pages"], 1)

    def test_broken_local_story_image_is_reported(self):
        (self.root / "stories" / "story-1.html").write_text(
            '<h1>Story</h1><img src="../covers/missing.jpg">', encoding="utf-8"
        )
        report = build_report(self.root)
        self.assertEqual(report["metrics"]["broken_story_images"], 1)
        self.assertEqual(report["overall"], "ATTENTION")

    def test_invalid_manifest_cover_url_is_flagged(self):
        manifest = json.loads((self.root / "covers.json").read_text(encoding="utf-8"))
        manifest["story-story-1"]["url"] = "not-a-valid-image-url"
        (self.root / "covers.json").write_text(json.dumps(manifest), encoding="utf-8")
        report = build_report(self.root)
        self.assertEqual(report["metrics"]["incomplete_cover_attributions"], 1)
        self.assertEqual(report["overall"], "WATCH")

    def test_missing_manifest_cover_file_is_reported(self):
        manifest = json.loads((self.root / "covers.json").read_text(encoding="utf-8"))
        manifest["story-story-1"]["file"] = "covers/missing.jpg"
        (self.root / "covers.json").write_text(json.dumps(manifest), encoding="utf-8")
        report = build_report(self.root)
        self.assertEqual(report["metrics"]["missing_cover_files"], 1)
        self.assertEqual(report["overall"], "ATTENTION")

    def test_missing_story_cover_uses_warning_not_failure(self):
        (self.root / "covers.json").write_text("{}", encoding="utf-8")
        report = build_report(self.root)
        self.assertEqual(report["metrics"]["published_stories_without_cover"], 1)
        self.assertEqual(report["overall"], "WATCH")


    def test_stale_headline_feed_is_reported_as_warning(self):
        data = json.loads((self.root / "news.json").read_text(encoding="utf-8"))
        data["updated"] = "2026-12-24T08:00:00+00:00"
        (self.root / "news.json").write_text(json.dumps(data), encoding="utf-8")
        report = build_report(self.root, now=self.now)
        self.assertGreater(report["metrics"]["headline_feed_age_hours"], 26)
        self.assertEqual(report["overall"], "WATCH")
        freshness = [row for row in report["checks"] if row[0] == "Headline feed freshness"]
        self.assertEqual(freshness[0][1], "WARN")

    def test_missing_daily_newsletter_edition_is_reported_as_warning(self):
        (self.root / "newsletter" / "2026-12-26.html").unlink()
        report = build_report(self.root, now=self.now)
        self.assertEqual(report["metrics"]["daily_newsletter_bytes"], 0)
        self.assertEqual(report["overall"], "WATCH")
        edition = [row for row in report["checks"] if row[0] == "Daily newsletter edition"]
        self.assertEqual(edition[0][1], "WARN")

    def test_duplicate_headlines_are_flagged(self):
        data = json.loads((self.root / "news.json").read_text(encoding="utf-8"))
        data["items"].append(data["items"][0])
        (self.root / "news.json").write_text(json.dumps(data), encoding="utf-8")
        report = build_report(self.root)
        self.assertEqual(report["metrics"]["duplicate_headlines"], 1)
        self.assertEqual(report["overall"], "WATCH")


if __name__ == "__main__":
    unittest.main()
