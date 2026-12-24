import importlib.util
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("news_bot_runner", ROOT / "scripts" / "news-bot-runner.py")
NEWS_BOT_RUNNER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(NEWS_BOT_RUNNER)


class NewsBotEditorialSafetyTests(unittest.TestCase):
    def test_existing_daily_news_workflow_keeps_its_publishing_behavior(self):
        workflow = (ROOT / ".github/workflows/daily-news.yml").read_text(encoding="utf-8")
        self.assertIn("--auto-publish", workflow)
        self.assertIn("daily_desk.py --site-dir", workflow)

    def test_bot_runner_never_requests_direct_publication(self):
        runner = (ROOT / "scripts/news-bot-runner.py").read_text(encoding="utf-8")
        self.assertNotIn("--auto-publish", runner)
        self.assertIn('"--beats"', runner)
        self.assertIn('"--attempts"', runner)

    def test_bot_dashboard_keeps_api_credentials_server_side(self):
        page = (ROOT / "news-automation.html").read_text(encoding="utf-8")
        self.assertIn('gate.js" data-role="admin"', page)
        self.assertIn("news_bot_settings", page)
        self.assertIn("GitHub", page)
        self.assertNotRegex(page, r"(?:sk-[A-Za-z0-9]{12,}|sb_secret_[A-Za-z0-9_-]{12,})")

    def test_migration_restricts_settings_to_admin(self):
        migration = (ROOT / "supabase/migration-36-news-bot-automation.sql").read_text(encoding="utf-8")
        self.assertIn("public.current_role() = 'admin'", migration)
        self.assertIn("news_bot_seen_sources", migration)
        self.assertIn("newsapi_interval_minutes", migration)
        self.assertIn("create table if not exists public.news_bot_runs", migration)

    def test_runner_logs_and_keyword_deduplication(self):
        runner = (ROOT / "scripts/news-bot-runner.py").read_text(encoding="utf-8")
        self.assertIn("news_bot_runs", runner)
        self.assertIn("news_bot_seen_sources", runner)
        self.assertIn("newsapi_last_fetch_at", runner)
        self.assertIn("newsapi_interval_minutes", runner)
        self.assertIn("No new headline matched", runner)
        self.assertIn('status": "success"', runner)
        self.assertIn('status": "failed"', runner)
        self.assertIn('"--result-json"', runner)
        self.assertIn("processed_source_payload", runner)
        self.assertIn("fresh_items", runner)

    def test_only_successfully_submitted_sources_are_marked_seen(self):
        matches = [
            {"link": "https://news.test/a", "headline": "A", "category": "World"},
            {"link": "https://news.test/b", "headline": "B", "category": "Business"},
            {"link": "https://news.test/c", "headline": "C", "category": "World"},
        ]
        processed = [
            {"link": "https://news.test/b"},
            {"link": "https://news.test/b"},
            {"link": "https://news.test/not-matched"},
        ]
        self.assertEqual(
            NEWS_BOT_RUNNER.processed_source_payload(matches, processed),
            [{"link": "https://news.test/b", "headline": "B", "category": "Business"}],
        )

    def test_daily_desk_reports_only_successful_submissions(self):
        desk = (ROOT / "research-kit/daily_desk.py").read_text(encoding="utf-8")
        self.assertIn('ap.add_argument("--result-json"', desk)
        self.assertIn("save_processed_sources(args.result_json, processed_sources)", desk)
        self.assertIn('f.write("\\n")', desk)

    def test_news_bot_scheduler_protects_the_daily_news_window(self):
        workflow = (ROOT / ".github/workflows/news-bot-automation.yml").read_text(encoding="utf-8")
        daily = (ROOT / ".github/workflows/daily-news.yml").read_text(encoding="utf-8")
        self.assertIn('group: site-writes', workflow)
        self.assertIn('cron: "0 2 * * *"', workflow)
        self.assertNotIn('cron: "*/15 * * * *"', workflow)
        self.assertIn('cron: "30 3 * * *"', daily)


if __name__ == "__main__":
    unittest.main()
