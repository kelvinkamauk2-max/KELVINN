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
    "story-8f31bb0b-510f-4397-a33e-fd342d488167",
)


class CoverManifestFallbackTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.manifest = json.loads((ROOT / "covers.json").read_text(encoding="utf-8"))

    def test_every_manifest_record_resolves_to_a_real_asset(self):
        for key, entry in self.manifest.items():
            with self.subTest(story=key):
                self.assertTrue(entry.get("url") or entry.get("file"), f"{key} has no cover asset")
                if key.startswith("story-"):
                    self.assertTrue(entry.get("title"), f"{key} has no title")
                    self.assertTrue(entry.get("alt"), f"{key} has no alt text")
                    self.assertTrue(entry.get("creator"), f"{key} has no creator")
                    self.assertTrue(entry.get("license"), f"{key} has no licence")
                if entry.get("file"):
                    relative = Path(entry["file"])
                    self.assertFalse(relative.is_absolute(), f"{key} local cover path must be relative")
                    self.assertNotIn("..", relative.parts, f"{key} local cover path escapes the repository")
                    self.assertTrue((ROOT / relative).is_file(), f"{key} local cover file is missing")
                else:
                    self.assertTrue(entry["url"].startswith("https://"), f"{key} remote cover must use HTTPS")

    def test_existing_story_manifest_records_are_preserved_and_attributed(self):
        for key in REQUIRED_COVER_KEYS:
            with self.subTest(story=key):
                entry = self.manifest[key]
                for field in ("title", "url", "alt", "creator", "license", "landing"):
                    self.assertTrue(entry.get(field), f"{key} missing {field}")
                self.assertTrue(entry["url"].startswith("https://"))
                self.assertTrue(entry["landing"].startswith("https://"))
                if entry.get("author_supplied"):
                    self.assertFalse(entry.get("license_url"), "author-supplied cover should retain its permission-based attribution")
                else:
                    self.assertTrue(entry.get("provider"), f"{key} missing provider")
                    self.assertTrue(entry.get("license_url"), f"{key} missing license_url")
                    self.assertTrue(entry["license_url"].startswith("https://"))
        self.assertTrue(self.manifest["story-8f31bb0b-510f-4397-a33e-fd342d488167"]["author_supplied"])

    def test_homepage_and_published_archive_resolve_manifest_covers(self):
        homepage = (ROOT / "index.html").read_text(encoding="utf-8")
        archive = (ROOT / "published.html").read_text(encoding="utf-8")
        self.assertIn('coverCredits["story-" + s.id]', homepage)
        self.assertIn('entry.file || entry.url || s.cover_url || ""', homepage)
        self.assertIn('entry.author_supplied', homepage)
        self.assertIn('coverCredits["story-" + s.id]', archive)
        self.assertIn('entry.file || entry.url || s.cover_url || ""', archive)
        self.assertIn('entry.author_supplied', archive)

    def test_newsroom_uses_manifest_cover_and_branded_image_fallback(self):
        newsroom = (ROOT / "newsroom-next.js").read_text(encoding="utf-8")
        self.assertIn('coverManifest["story-"+row.id]', newsroom)
        self.assertIn('fetch("covers.json"', newsroom)
        self.assertIn('img.src="og/newsroom-card.png"', newsroom)
        self.assertIn('function coverCredit(item)', newsroom)
        self.assertIn('entry.file||entry.url||row.cover_url||"og/newsroom-card.png"', newsroom)

    def test_story_reader_uses_same_manifest_asset_and_always_has_brand_fallback(self):
        reader = (ROOT / "story.html").read_text(encoding="utf-8")
        self.assertIn("manifestCover.file || manifestCover.url", reader)
        self.assertIn("if (storyHero) {", reader)
        self.assertIn('base + "og/newsroom-card.png"', reader)

    def test_preview_cover_audit_uses_preview_origin_for_local_assets(self):
        smoke = (ROOT / "scripts" / "smoke-test-site.mjs").read_text(encoding="utf-8")
        self.assertIn("new URL(manifestEntry.file, base).href", smoke)

    def test_newsletter_uses_manifest_cover_and_attribution_metadata(self):
        newsletter = (ROOT / "scripts/build-newsletter.py").read_text(encoding="utf-8")
        template = (ROOT / "scripts/newsletter-template.html").read_text(encoding="utf-8")
        self.assertIn('entry.get("url")', newsletter)
        self.assertIn('"cover_license_url"', newsletter)
        self.assertIn('class="cover-credit"', template)
        self.assertIn('cover_author_supplied', template)

    def test_static_exporter_uses_story_keyed_manifest_and_linked_credits(self):
        exporter = (ROOT / "scripts/export-stories.js").read_text(encoding="utf-8")
        self.assertIn('Object.assign({ key: k }, c[k])', exporter)
        self.assertIn('c.key === "story-" + s.id', exporter)
        self.assertIn('hit.author_supplied', exporter)
        self.assertIn('hit.license_url', exporter)
        self.assertIn('const manifestCover = known.file ? SITE + "/" + known.file : known.url;', exporter)
        self.assertIn('s.cover_url = manifestCover;', exporter)


if __name__ == "__main__":
    unittest.main()

    def test_cover_modification_notes_are_visible_on_reader_and_archive_surfaces(self):
        homepage = (ROOT / "index.html").read_text(encoding="utf-8")
        archive = (ROOT / "published.html").read_text(encoding="utf-8")
        reader = (ROOT / "story.html").read_text(encoding="utf-8")
        exporter = (ROOT / "scripts" / "export-stories.js").read_text(encoding="utf-8")
        newsroom = (ROOT / "newsroom.js").read_text(encoding="utf-8")
        self.assertIn("entry.attribution", homepage)
        self.assertIn("entry.attribution", archive)
        self.assertIn("(entry && entry.attribution)", reader)
        self.assertIn("hit.attribution", exporter)
        self.assertIn("entry.attribution", newsroom)
