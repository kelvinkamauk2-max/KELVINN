import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class AutoBlogRecoveryWorkflowTests(unittest.TestCase):
    def test_dispatch_run_is_filtered_with_local_jq_after_gh_run_list(self):
        workflow = (ROOT / ".github" / "workflows" / "autoblog-recovery.yml").read_text(encoding="utf-8")
        self.assertIn('if retry_runs=$(gh run list', workflow)
        self.assertIn('printf \'%s\' "$retry_runs" | jq --arg dispatched "$dispatch_time"', workflow)
        self.assertNotIn('--json databaseId,createdAt --jq --arg dispatched', workflow)

    def test_github_lookup_failure_is_retried_instead_of_aborting(self):
        workflow = (ROOT / ".github" / "workflows" / "autoblog-recovery.yml").read_text(encoding="utf-8")
        self.assertIn("GitHub Actions run lookup failed on recovery attempt", workflow)
        self.assertIn("for attempt in $(seq 1 3)", workflow)
        self.assertIn("for attempt in $(seq 1 12)", workflow)
        self.assertIn("GitHub Actions scheduled-run lookup failed", workflow)

    def test_recovery_dispatches_only_the_existing_autoblog_workflow(self):
        workflow = (ROOT / ".github" / "workflows" / "autoblog-recovery.yml").read_text(encoding="utf-8")
        self.assertIn("gh workflow run daily-blogs.yml", workflow)
        self.assertNotIn("daily-news.yml", workflow)
        self.assertIn("exit 0", workflow)


if __name__ == "__main__":
    unittest.main()
