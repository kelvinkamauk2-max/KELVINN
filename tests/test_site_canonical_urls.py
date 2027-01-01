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
        self.assertIn('const canonical = SITE + "/story.html?id=" + encodeURIComponent(s.id);', content)
        self.assertIn('const canonical = SITE + "/contributors/" + p.id;', content)
        self.assertIn('loc: SITE + "/story.html?id=" + encodeURIComponent(s.id),', content)
        self.assertIn('const link = SITE + "/story.html?id=" + encodeURIComponent(s.id);', content)
        self.assertNotIn('SITE + "/stories/" + s.id + ".html"', content)

    def test_homepage_accent_text_uses_accessible_foreground(self):
        content = (ROOT / "style.css").read_text(encoding="utf-8")
        self.assertIn("--on-accent:#071A18", content)

    def test_homepage_breaking_ticker_shows_one_static_accessible_headline(self):
        content = (ROOT / "index.html").read_text(encoding="utf-8")
        styles = (ROOT / "homepage-reference.css").read_text(encoding="utf-8")
        self.assertIn("var headline = items[0] || {};", content)
        self.assertIn('track.innerHTML = link', content)
        self.assertNotIn("var decorativeHtml =", content)
        self.assertIn(".home-page .it-ticker .tick-track{width:100%;animation:none!important;transform:none!important}", styles)


    def test_public_metadata_stays_within_search_snippet_limits(self):
        for relative in ("join.html", "masthead.html", "write.html"):
            with self.subTest(path=relative):
                content = (ROOT / relative).read_text(encoding="utf-8")
                title = content.split("<title>", 1)[1].split("</title>", 1)[0]
                description = content.split('<meta name="description" content="', 1)[1].split('"', 1)[0]
                self.assertLessEqual(len(title), 60)
                self.assertLessEqual(len(description), 160)

    def test_published_archive_has_static_editorial_context(self):
        content = (ROOT / "published.html").read_text(encoding="utf-8")
        self.assertIn("Explore original IronTeal reporting", content)
        self.assertIn("published corrections or updates", content)
        self.assertIn("Newest stories appear first", content)

    def test_public_urls_use_cloudflare_pages_host(self):
        for relative in PUBLIC_URL_FILES:
            with self.subTest(path=relative):
                content = (ROOT / relative).read_text(encoding="utf-8")
                self.assertIn("https://ironteal.pages.dev", content)
                self.assertNotIn(
                    "https://kelvinkamauk2-max.github.io/KELVINN", content
                )




class CleanCanonicalUrlTests(unittest.TestCase):
    def test_root_page_canonicals_use_extensionless_cloudflare_paths(self):
        expected = {
            "advertise.html": "/advertise",
            "media-kit.html": "/media-kit",
            "newsletter.html": "/newsletter",
            "newsroom.html": "/newsroom",
            "published.html": "/published",
            "work.html": "/work",
            "write.html": "/write",
        }
        for relative, path in expected.items():
            with self.subTest(path=relative):
                content = (ROOT / relative).read_text(encoding="utf-8")
                self.assertIn('rel="canonical" href="https://ironteal.pages.dev' + path + '"', content)
                self.assertIn('property="og:url" content="https://ironteal.pages.dev' + path + '"', content)

    def test_story_and_contributor_generators_use_clean_canonical_urls(self):
        exporter = (ROOT / "scripts/export-stories.js").read_text(encoding="utf-8")
        story_page = (ROOT / "story.html").read_text(encoding="utf-8")
        contributor_page = (ROOT / "contributor.html").read_text(encoding="utf-8")
        self.assertIn('const canonical = SITE + "/story.html?id=" + encodeURIComponent(s.id);', exporter)
        self.assertIn('const canonical = SITE + "/contributors/" + p.id;', exporter)
        self.assertIn('loc: SITE + "/story.html?id=" + encodeURIComponent(s.id),', exporter)
        self.assertIn('const link = SITE + "/story.html?id=" + encodeURIComponent(s.id);', exporter)
        self.assertIn('var pageUrl = "https://ironteal.pages.dev/story.html?id=" + encodeURIComponent(id);', story_page)
        self.assertIn('https://ironteal.pages.dev/contributors/" + id;', contributor_page)
        self.assertNotIn('"/stories/" + id + ".html"', story_page)
        self.assertNotIn('"/contributors/" + id + ".html"', contributor_page)

    def test_noindex_community_page_still_uses_clean_canonical(self):
        community = (ROOT / "community.html").read_text(encoding="utf-8")
        self.assertIn('rel="canonical" href="https://ironteal.pages.dev/community"', community)

    def test_empty_stories_directory_redirects_without_matching_story_routes(self):
        redirects = (ROOT / "_redirects").read_text(encoding="utf-8")
        self.assertIn("/stories /published 301", redirects)
        self.assertIn("/stories/ /published 301", redirects)
        self.assertNotIn("/stories/*", redirects)


if __name__ == "__main__":
    unittest.main()
