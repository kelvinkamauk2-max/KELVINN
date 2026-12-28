"""Keyboard-navigation checks for IronTeal's public and staff pages."""

from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
PAGES_WITH_SKIP_LINKS = (
    "admin.html",
    "dashboard.html",
    "newsroom.html",
    "published.html",
    "story.html",
    "login.html",
    "board.html",
    "growth.html",
    "search.html",
    "members.html",
    "account.html",
    "profile.html",
    "profile-view.html",
    "community.html",
    "following.html",
    "messages.html",
    "mind-games.html",
    "join.html",
    "desk.html",
    "news-bots.html",
    "research-copilot.html",
    "write.html",
    "advertise.html",
    "help.html",
    "policies.html",
)


class StaffPageNavigationTests(unittest.TestCase):
    def test_primary_pages_have_working_skip_links(self):
        for relative in PAGES_WITH_SKIP_LINKS:
            with self.subTest(path=relative):
                content = (ROOT / relative).read_text(encoding="utf-8")
                self.assertIn('<a class="skip" href="#main-content">', content)
                self.assertIn('id="main-content"', content)
                self.assertEqual(content.count('id="main-content"'), 1)

    def test_existing_skip_link_focus_style_is_available(self):
        stylesheet = (ROOT / "style.css").read_text(encoding="utf-8")
        self.assertIn(".skip:focus", stylesheet)
        self.assertIn(":focus-visible", stylesheet)

    def test_homepage_keeps_its_existing_skip_to_latest_link(self):
        homepage = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('<a class="skip" href="#latest">Skip to latest reporting</a>', homepage)


if __name__ == "__main__":
    unittest.main()
