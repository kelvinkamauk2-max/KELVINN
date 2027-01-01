"""Regression tests for generated article SEO and cover metadata."""
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXPORTER = ROOT / "scripts" / "export-stories.js"


class ArticleMetadataTests(unittest.TestCase):
    def run_node_assertions(self, source):
        result = subprocess.run(
            ["node", "-e", source],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_description_is_normalized_and_bounded(self):
        self.run_node_assertions(r"""
const assert = require("node:assert/strict");
const { metaDescription } = require("./scripts/export-stories.js");
assert.equal(metaDescription("  Short\n description  "), "Short description");
const long = "A useful editorial description with enough words to test the truncation behaviour safely and consistently. ".repeat(3);
const result = metaDescription(long, "fallback");
assert.ok(result.length <= 160, result.length);
assert.ok(result.endsWith("…"));
""")

    def test_article_head_includes_dates_author_section_and_image_alt(self):
        self.run_node_assertions(r"""
const assert = require("node:assert/strict");
const { head } = require("./scripts/export-stories.js");
const html = head({
  title: "Example headline",
  description: "A clear summary",
  canonical: "https://ironteal.pages.dev/stories/example.html",
  image: "https://ironteal.pages.dev/covers/example.jpg",
  imageAlt: "Journalists in a newsroom",
  ogType: "article",
  publishedAt: "2026-12-24T08:00:00Z",
  modifiedAt: "2026-12-24T09:00:00Z",
  section: "Technology",
  author: "A. Reporter"
});
for (const token of [
  'name="robots" content="index,follow,max-image-preview:large"',
  'property="article:published_time"',
  'property="article:modified_time"',
  'property="article:section" content="Technology"',
  'property="article:author" content="A. Reporter"',
  'property="og:image:alt" content="Journalists in a newsroom"',
  'name="twitter:image:alt" content="Journalists in a newsroom"'
]) assert.ok(html.includes(token), token);
""")


    def test_reader_invitation_is_optional_and_returns_to_full_article(self):
        self.run_node_assertions(r"""
const assert = require("node:assert/strict");
const { readerInviteHtml } = require("./scripts/export-stories.js");
const id = "story-123";
const html = readerInviteHtml(id);
assert.ok(html.includes('class="reader-invite"'));
assert.ok(html.includes("Every article remains free to read."));
assert.ok(html.includes("../members.html?next=" + encodeURIComponent("/stories/" + id)));
assert.ok(html.includes("../login.html?next=" + encodeURIComponent("/stories/" + id)));
assert.ok(html.includes('data-reader-invite-dismiss'));
assert.ok(html.includes("sessionStorage"));
assert.ok(!html.includes("preventDefault"));
""")

    def test_cover_alt_uses_manifest_description_then_fallback(self):
        self.run_node_assertions(r"""
const assert = require("node:assert/strict");
const { coverAlt } = require("./scripts/export-stories.js");
const manifest = [{
  url: "https://cdn.example/photo.jpg",
  alt: "A press briefing with microphones"
}];
assert.equal(
  coverAlt("https://cdn.example/photo.jpg?size=large", manifest, "Story title"),
  "A press briefing with microphones"
);
assert.equal(coverAlt("", manifest, "Story title"), "Story title");
""")


    def test_story_reader_renders_branded_hero_when_article_has_no_cover(self):
        content = (ROOT / "story.html").read_text(encoding="utf-8")
        self.assertIn('var storyHeroUrl = s.cover_url || (base + "og/newsroom-card.png");', content)
        self.assertIn('class="story-hero-figure"', content)
        self.assertIn('esc(storyHeroUrl)', content)
        self.assertIn('base + s.cover_url.replace', content)
        self.assertIn('IronTeal newsroom cover', content)
        self.assertIn('storyHero.addEventListener("error"', content)
        self.assertNotIn('onerror="if(this.dataset.backup', content)

if __name__ == "__main__":
    unittest.main()
