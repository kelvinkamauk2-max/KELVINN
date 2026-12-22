"""Regression checks for IronTeal's production canonical host."""

from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
PUBLIC_URL_FILES = (
    "index.html",
    "home.html",
    "advertise.html",
    "newsletter.html",
    "newsroom.html",
    "published.html",
    "work.html",
    "write.html",
    "contributor.html",
    "story.html",
    "sitemap.xml",
    "scripts/export-stories.js",
    "scripts/build-newsletter.py",
    "newsletter/index.html",
    *(f"newsletter/2026-12-{day:02d}.html" for day in range(10, 23)),
)


class CanonicalHostTests(unittest.TestCase):
    def test_public_urls_use_cloudflare_pages_host(self):
        for relative in PUBLIC_URL_FILES:
            with self.subTest(path=relative):
                content = (ROOT / relative).read_text(encoding="utf-8")
                self.assertIn("https://ironteal.pages.dev", content)
                self.assertNotIn(
                    "https://kelvinkamauk2-max.github.io/KELVINN", content
                )


if __name__ == "__main__":
    unittest.main()
