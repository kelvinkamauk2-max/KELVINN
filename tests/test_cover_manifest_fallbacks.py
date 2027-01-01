import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
REQUIRED_COVER_KEYS = (
    "story-c37bcced-d5c5-4fd0-b43c-6c447de2f964",
    "story-7beb8e63-d014-438e-a8f2-0383c6b112b6",
    "story-84a11fdf-c36f-4988-b7c1-da1e88b5fa5a",
    "story-a3ee1040-e888-440e-99fc-51eca56c93c1",
    "story-adf6f880-7843-4a9b-8a63-96a1d74f1458",
    "story-6f6712f1-a2cd-495e-85ff-b5420acd4886",
    "story-fffa0589-64ab-4af0-9693-a8ed6d9901b8",
    "story-545fe2eb-dcd9-4a33-b02d-9e2a71d71720",
    "story-b86537ff-faea-4318-937b-cd84ce98ea8f",
)


class CoverManifestFallbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((ROOT / "covers.json").read_text(encoding="utf-8"))

    def test_missing_and_unattributed_covers_have_verified_source_metadata(self):
        for key in REQUIRED_COVER_KEYS:
            with self.subTest(story=key):
                entry = self.manifest[key]
                for field in ("title", "url", "alt", "provider", "creator", "license", "license_url", "landing"):
                    self.assertTrue(entry.get(field), f"{key} missing {field}")
                self.assertTrue(entry["url"].startswith("https://"))
                self.assertTrue(entry["license_url"].startswith("https://"))
                self.assertTrue(entry["landing"].startswith("https://"))

    def test_homepage_uses_manifest_image_before_branded_fallback(self):
        content = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('coverCredits["story-" + s.id]', content)
        self.assertIn('if (!s.cover_url) s.cover_url = entry.url || entry.file || "";', content)
        self.assertIn('var fallback = "thumbs/" + s.id + ".png";', content)
        self.assertIn('var brandFallback = "og/newsroom-card.png";', content)
        self.assertIn("entry.author_supplied", content)
        birthday = self.manifest["story-8f31bb0b-510f-4397-a33e-fd342d488167"]
        self.assertTrue(birthday["author_supplied"])

    def test_published_archive_and_story_reader_use_manifest_image_fallbacks(self):
        archive = (ROOT / "published.html").read_text(encoding="utf-8")
        story = (ROOT / "story.html").read_text(encoding="utf-8")
        self.assertIn('coverCredits["story-" + s.id]', archive)
        self.assertIn('var coverEntry = coverManifest["story-" + id] || {};', story)
        self.assertIn('if (!s.cover_url) s.cover_url = coverEntry.url || coverEntry.file || "";', story)
        self.assertIn('og/newsroom-card.png', story)

    def test_static_exporter_uses_story_keyed_manifest_and_working_reader_route(self):
        exporter = (ROOT / "scripts/export-stories.js").read_text(encoding="utf-8")
        self.assertIn('Object.assign({ key: k }, c[k])', exporter)
        self.assertIn('c.key === "story-" + s.id', exporter)
        self.assertIn('SITE + "/story.html?id=" + encodeURIComponent(s.id)', exporter)
        self.assertNotIn('SITE + "/stories/" + s.id', exporter)

    def test_newsroom_and_newsletter_use_manifest_images_and_linked_credits(self):
        newsroom = (ROOT / "newsroom-next.js").read_text(encoding="utf-8")
        newsletter = (ROOT / "scripts/build-newsletter.py").read_text(encoding="utf-8")
        template = (ROOT / "scripts/newsletter-template.html").read_text(encoding="utf-8")
        self.assertIn('coverManifest["story-"+row.id]', newsroom)
        self.assertIn('entry.get("url")', newsletter)
        self.assertIn('"cover_license_url"', newsletter)
        self.assertIn('class="cover-credit"', template)


if __name__ == "__main__":
    unittest.main()
