import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "validate-publishing.py"


class PublishingBundleTests(unittest.TestCase):
    def build_site(self, root):
        (root / "stories").mkdir()
        (root / "og").mkdir()
        (root / "thumbs").mkdir()
        (root / "og" / "newsroom-card.png").write_bytes(b"fallback")
        (root / "news.json").write_text(json.dumps({
            "items": [{"headline": "Example story", "link": "https://example.com/story"}]
        }), encoding="utf-8")
        (root / "stories" / "story-1.html").write_text(
            '<html><body><h1>Example story</h1><div class="storybody"><p>' +
            ("Editorial content " * 30) + "</p></div>" +
            "<img src='../thumbs/story-1.png'></body></html>",
            encoding="utf-8")
        (root / "thumbs" / "story-1.png").write_bytes(b"image")
        (root / "feed.xml").write_text(
            '<?xml version="1.0"?><rss version="2.0"><channel><item>'
            '<title>Example story</title><link>https://site.test/stories/story-1.html</link>'
            '</item></channel></rss>', encoding="utf-8")

    def run_validator(self, root):
        return subprocess.run(
            [sys.executable, str(SCRIPT), "--site-dir", str(root)],
            capture_output=True, text=True, check=False
        )

    def test_valid_bundle_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.build_site(root)
            result = self.run_validator(root)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


    def test_valid_bundle_accepts_clean_story_url(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.build_site(root)
            feed = root / "feed.xml"
            feed.write_text(
                feed.read_text(encoding="utf-8").replace(
                    "/stories/story-1.html", "/stories/story-1"
                ),
                encoding="utf-8"
            )
            result = self.run_validator(root)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


    def test_article_body_below_minimum_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.build_site(root)
            page = root / "stories" / "story-1.html"
            page.write_text(
                '<html><body><h1>Example story</h1><div class="storybody"><p>Only a few words.</p></div>' + ("<!-- fixture padding -->" * 20) + '</body></html>',
                encoding="utf-8"
            )
            result = self.run_validator(root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("article body is incomplete", result.stdout)

    def test_placeholder_article_body_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.build_site(root)
            page = root / "stories" / "story-1.html"
            page.write_text(
                '<html><body><h1>Example story</h1><div class="storybody"><p>'
                + ("This is editorial copy. " * 3)
                + "The full text will be archived here shortly.</p></div>" + ("<!-- fixture padding -->" * 20) + "</body></html>",
                encoding="utf-8"
            )
            result = self.run_validator(root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("placeholder or fallback", result.stdout)

    def test_placeholder_headline_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.build_site(root)
            page = root / "stories" / "story-1.html"
            page.write_text(
                '<html><body><h1>Untitled draft</h1><div class="storybody"><p>'
                + ("Editorial content " * 30)
                + "</p></div></body></html>",
                encoding="utf-8"
            )
            result = self.run_validator(root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("placeholder H1", result.stdout)

    def test_missing_story_page_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.build_site(root)
            (root / "stories" / "story-1.html").unlink()
            self.assertEqual(self.run_validator(root).returncode, 1)

    def test_missing_local_image_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.build_site(root)
            (root / "thumbs" / "story-1.png").unlink()
            self.assertEqual(self.run_validator(root).returncode, 1)

    def test_valid_licence_attributed_cover_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.build_site(root)
            (root / "covers").mkdir()
            (root / "covers" / "story-story-1.jpg").write_bytes(bytes([255, 216, 255, 224]) + b"valid-jpeg")
            (root / "covers.json").write_text(json.dumps({
                "story-story-1": {
                    "url": "https://images.example.test/cover.jpg",
                    "creator": "A Photographer",
                    "license": "CC BY 4.0",
                    "license_url": "https://creativecommons.org/licenses/by/4.0/",
                    "landing": "https://example.test/photo",
                    "provider": "Openverse",
                    "file": "covers/story-story-1.jpg"
                }
            }), encoding="utf-8")
            result = self.run_validator(root)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_cover_without_attribution_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.build_site(root)
            (root / "covers").mkdir()
            (root / "covers" / "story-story-1.jpg").write_bytes(bytes([255, 216, 255, 224]) + b"valid-jpeg")
            (root / "covers.json").write_text(json.dumps({
                "story-story-1": {
                    "url": "https://images.example.test/cover.jpg",
                    "creator": "",
                    "license": "CC BY 4.0",
                    "landing": "https://example.test/photo",
                    "provider": "Openverse",
                    "file": "covers/story-story-1.jpg"
                }
            }), encoding="utf-8")
            result = self.run_validator(root)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            self.assertIn("missing attribution field creator", result.stdout)


if __name__ == "__main__":
    unittest.main()
