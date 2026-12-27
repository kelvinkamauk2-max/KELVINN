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


STATIC_CANONICALS = {
    "advertise.html": "https://ironteal.pages.dev/advertise",
    "newsletter.html": "https://ironteal.pages.dev/newsletter",
    "newsroom.html": "https://ironteal.pages.dev/newsroom",
    "published.html": "https://ironteal.pages.dev/published",
    "work.html": "https://ironteal.pages.dev/work",
    "write.html": "https://ironteal.pages.dev/write",
    "media-kit.html": "https://ironteal.pages.dev/media-kit",
    "community.html": "https://ironteal.pages.dev/community",
}


class CanonicalHostTests(unittest.TestCase):
    def test_static_public_pages_advertise_their_clean_canonical_urls(self):
        for relative, canonical in STATIC_CANONICALS.items():
            with self.subTest(path=relative):
                content = (ROOT / relative).read_text(encoding="utf-8")
                self.assertIn(f'<link rel="canonical" href="{canonical}">', content)
                if 'property="og:url"' in content:
                    self.assertIn(f'<meta property="og:url" content="{canonical}">', content)

    def test_generated_story_and_contributor_urls_use_clean_paths(self):
        content = (ROOT / "scripts/export-stories.js").read_text(encoding="utf-8")
        self.assertIn('const canonical = SITE + "/stories/" + s.id;', content)
        self.assertIn('const canonical = SITE + "/contributors/" + p.id;', content)
        self.assertIn('loc: SITE + "/stories/" + s.id,', content)
        self.assertIn('const link = SITE + "/stories/" + s.id;', content)
        self.assertNotIn('SITE + "/stories/" + s.id + ".html"', content)

    def test_homepage_accent_text_uses_accessible_foreground(self):
        content = (ROOT / "style.css").read_text(encoding="utf-8")
        self.assertIn("--on-accent:#071A18", content)

    def test_homepage_decorative_ticker_copy_is_not_keyboard_focusable(self):
        content = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('var decorativeHtml = html.replace(/<a class="tick-item"/g', content)
        self.assertIn('tabindex="-1"', content)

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
