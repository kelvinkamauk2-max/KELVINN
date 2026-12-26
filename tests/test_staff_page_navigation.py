"""Keyboard-navigation checks for IronTeal's staff display pages."""

from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class StaffPageNavigationTests(unittest.TestCase):
    def test_staff_pages_have_working_skip_links(self):
        for relative in ("admin.html", "dashboard.html"):
            with self.subTest(path=relative):
                content = (ROOT / relative).read_text(encoding="utf-8")
                self.assertIn('<a class="skip" href="#main-content">', content)
                self.assertIn('<main id="main-content">', content)
                self.assertEqual(content.count('id="main-content"'), 1)

    def test_existing_skip_link_focus_style_is_available(self):
        stylesheet = (ROOT / "style.css").read_text(encoding="utf-8")
        self.assertIn(".skip:focus", stylesheet)


if __name__ == "__main__":
    unittest.main()
