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
            "<html><body><h1>Example story</h1><p>" + ("Editorial content " * 30) + "</p>" +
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


if __name__ == "__main__":
    unittest.main()
