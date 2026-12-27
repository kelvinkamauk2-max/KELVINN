import json
import subprocess
import unittest
from unittest.mock import Mock

from scripts.wait_for_cloudflare_smoke import matching_run, wait_for_smoke


class CloudflareSmokePollingTests(unittest.TestCase):
    def test_matching_run_uses_exact_commit_sha(self):
        runs = [
            {"databaseId": 1, "headSha": "older", "status": "completed", "conclusion": "success"},
            {"databaseId": 2, "headSha": "target", "status": "completed", "conclusion": "success"},
        ]
        self.assertEqual(matching_run(runs, "target")["databaseId"], 2)

    def test_pending_run_with_null_conclusion_is_not_misparsed(self):
        calls = [
            subprocess.CompletedProcess([], 0, json.dumps([
                {"databaseId": 23, "headSha": "target", "status": "in_progress", "conclusion": None}
            ]), ""),
            subprocess.CompletedProcess([], 0, json.dumps([
                {"databaseId": 23, "headSha": "target", "status": "completed", "conclusion": "success"}
            ]), ""),
        ]
        runner = Mock(side_effect=calls)
        self.assertEqual(wait_for_smoke("target", attempts=2, interval=0, runner=runner, sleeper=lambda _: None), 0)
        self.assertEqual(runner.call_count, 2)

    def test_transient_github_api_failure_is_retried(self):
        calls = [
            subprocess.CompletedProcess([], 1, "", "HTTP 404"),
            subprocess.CompletedProcess([], 0, json.dumps([
                {"databaseId": 24, "headSha": "target", "status": "completed", "conclusion": "success"}
            ]), ""),
        ]
        runner = Mock(side_effect=calls)
        self.assertEqual(wait_for_smoke("target", attempts=2, interval=0, runner=runner, sleeper=lambda _: None), 0)
        self.assertEqual(runner.call_count, 2)

    def test_completed_failed_smoke_fails_immediately(self):
        runner = Mock(return_value=subprocess.CompletedProcess([], 0, json.dumps([
            {"databaseId": 25, "headSha": "target", "status": "completed", "conclusion": "failure"}
        ]), ""))
        self.assertEqual(wait_for_smoke("target", attempts=5, interval=0, runner=runner, sleeper=lambda _: None), 1)
        self.assertEqual(runner.call_count, 1)

    def test_no_matching_run_times_out(self):
        runner = Mock(return_value=subprocess.CompletedProcess([], 0, "[]", ""))
        self.assertEqual(wait_for_smoke("target", attempts=2, interval=0, runner=runner, sleeper=lambda _: None), 1)
        self.assertEqual(runner.call_count, 2)

    def test_invalid_polling_arguments_fail(self):
        self.assertEqual(wait_for_smoke("", attempts=2, interval=0, runner=Mock()), 2)
        self.assertEqual(wait_for_smoke("target", attempts=0, interval=0, runner=Mock()), 2)


if __name__ == "__main__":
    unittest.main()
