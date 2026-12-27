import unittest

from scripts.check_daily_desk_quality import extractive_drafts_held


class DailyDeskQualityGuardTests(unittest.TestCase):
    def test_zero_held_drafts_is_not_a_quality_failure(self):
        log = (
            "Daily desk: target 15; 0 draft(s) written, 0 published, "
            "0 sent to editorial review, 0 extractive draft(s) held, "
            "0 failed submission(s)."
        )
        self.assertEqual(extractive_drafts_held(log), 0)

    def test_positive_held_draft_count_is_detected(self):
        log = (
            "Daily desk: target 15; 4 draft(s) written, 2 published, "
            "1 sent to editorial review, 1 extractive draft(s) held, "
            "0 failed submission(s)."
        )
        self.assertEqual(extractive_drafts_held(log), 1)

    def test_story_level_extractively_held_message_is_not_used_as_a_count(self):
        log = (
            "extractive draft (writing model unavailable); held back, NOT published.\n"
            "Daily desk: target 15; 0 draft(s) written, 0 published, "
            "0 sent to editorial review, 0 extractive draft(s) held, "
            "0 failed submission(s)."
        )
        self.assertEqual(extractive_drafts_held(log), 0)

    def test_positive_count_in_any_summary_is_detected(self):
        log = (
            "Daily desk: target 15; 0 draft(s) written, 0 published, "
            "0 sent to editorial review, 0 extractive draft(s) held, "
            "0 failed submission(s).\n"
            "Daily desk: target 15; 2 draft(s) written, 1 published, "
            "0 sent to editorial review, 1 extractive draft(s) held, "
            "0 failed submission(s)."
        )
        self.assertEqual(extractive_drafts_held(log), 1)

    def test_missing_summary_is_distinguished_from_zero(self):
        self.assertIsNone(extractive_drafts_held("Daily desk started; no summary was emitted."))


if __name__ == "__main__":
    unittest.main()
