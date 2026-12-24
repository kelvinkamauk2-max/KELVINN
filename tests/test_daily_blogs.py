import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "research-kit"))

import daily_blogs


class DailyBlogsTests(unittest.TestCase):
    def test_selects_five_distinct_least_recent_topics(self):
        topics = ["AI agents", "Global trade", "Health systems", "Climate response",
                  "AI agents", "Music economics", "Oil prices"]
        state = {"last": {"AI agents": "2026-12-24T08:00:00",
                          "Global trade": "2026-12-23T08:00:00"}}
        selected = daily_blogs.select_topics(topics, state, 5)
        self.assertEqual(len(selected), 5)
        self.assertEqual(len(set(selected)), 5)
        self.assertIn("Health systems", selected)
        self.assertIn("Climate response", selected)

    def test_category_mapping_uses_existing_story_categories(self):
        self.assertEqual(daily_blogs.category_for_topic("health systems and medicines"), "Health")
        self.assertEqual(daily_blogs.category_for_topic("African infrastructure and trade"), "Business")
        self.assertEqual(daily_blogs.category_for_topic("climate disasters"), "World")
        self.assertEqual(daily_blogs.category_for_topic("AI agents in business workflows"), "Technology")

    def test_requires_five_unique_topics(self):
        self.assertEqual(len(daily_blogs.select_topics(["AI", "AI", "Health"], {}, 5)), 2)


if __name__ == "__main__":
    unittest.main()
