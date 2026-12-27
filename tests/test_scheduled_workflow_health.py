import unittest
from datetime import date

from scripts.check_scheduled_workflow_health import evaluate_runs


class ScheduledWorkflowHealthTests(unittest.TestCase):
    def test_today_successful_scheduled_run_passes(self):
        runs = [{
            "id": 123, "event": "schedule", "created_at": "2026-12-27T03:30:00Z",
            "status": "completed", "conclusion": "success",
        }]
        status, detail = evaluate_runs(runs, "daily-news.yml", date(2026, 12, 27))
        self.assertEqual(status, "PASS")
        self.assertIn("123", detail)

    def test_missing_scheduled_run_fails(self):
        status, detail = evaluate_runs([], "daily-news.yml", date(2026, 12, 27))
        self.assertEqual(status, "FAIL")
        self.assertIn("No scheduled run", detail)

    def test_failed_scheduled_run_fails(self):
        runs = [{
            "id": 124, "event": "schedule", "created_at": "2026-12-27T03:30:00Z",
            "status": "completed", "conclusion": "failure",
        }]
        status, detail = evaluate_runs(runs, "daily-news.yml", date(2026, 12, 27))
        self.assertEqual(status, "FAIL")
        self.assertIn("failure", detail)

    def test_in_progress_scheduled_run_fails_closed(self):
        runs = [{
            "id": 125, "event": "schedule", "created_at": "2026-12-27T03:30:00Z",
            "status": "in_progress", "conclusion": None,
        }]
        status, detail = evaluate_runs(runs, "daily-news.yml", date(2026, 12, 27))
        self.assertEqual(status, "FAIL")
        self.assertIn("in_progress", detail)

    def test_nairobi_date_is_used_not_utc_date(self):
        runs = [{
            "id": 126, "event": "schedule", "created_at": "2026-12-26T22:00:00Z",
            "status": "completed", "conclusion": "success",
        }]
        status, _ = evaluate_runs(runs, "daily-news.yml", date(2026, 12, 27))
        self.assertEqual(status, "PASS")

    def test_manual_run_does_not_substitute_for_scheduled_run(self):
        runs = [{
            "id": 127, "event": "workflow_dispatch", "created_at": "2026-12-27T03:30:00Z",
            "status": "completed", "conclusion": "success",
        }]
        status, _ = evaluate_runs(runs, "daily-news.yml", date(2026, 12, 27))
        self.assertEqual(status, "FAIL")


if __name__ == "__main__":
    unittest.main()
