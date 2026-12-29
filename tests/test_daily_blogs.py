import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "research-kit"))

import daily_blogs
import submit_story
from unittest.mock import patch


class DailyBlogsTests(unittest.TestCase):
    def test_autoblog_smoke_verification_dispatches_and_polls_matching_run(self):
        workflow = (ROOT / ".github" / "workflows" / "daily-blogs.yml").read_text(encoding="utf-8")
        self.assertIn("gh workflow run cloudflare-live-smoke.yml", workflow)
        self.assertIn('python scripts/wait_for_cloudflare_smoke.py "$commit"', workflow)
        helper = (ROOT / "scripts" / "wait_for_cloudflare_smoke.py").read_text(encoding="utf-8")
        self.assertIn('"--event", "workflow_dispatch"', helper)
        self.assertIn('run.get("headSha") == commit_sha', helper)
        self.assertIn("GitHub Actions run lookup failed", helper)
        self.assertNotIn("gh run watch", workflow)

    def test_publish_workflow_dispatches_and_polls_live_smoke_run(self):
        workflow = (ROOT / ".github" / "workflows" / "daily-blogs.yml").read_text(encoding="utf-8")
        self.assertIn('python scripts/wait_for_cloudflare_smoke.py "$commit"', workflow)
        self.assertIn("gh workflow run cloudflare-live-smoke.yml", workflow)

    def test_live_smoke_runs_are_not_cancelled_by_later_pushes(self):
        workflow = (ROOT / ".github" / "workflows" / "cloudflare-live-smoke.yml").read_text(encoding="utf-8")
        self.assertIn("cancel-in-progress: false", workflow)

    def test_writer_prompt_requires_a_real_headline_not_placeholder_text(self):
        prompt = (ROOT / "research-kit" / "prompts" / "writer.txt").read_text(encoding="utf-8")
        self.assertIn("Never output the literal word 'Headline' or 'Title'", prompt)
        self.assertIn("specific, factual headline", prompt)

    @unittest.skipUnless(hasattr(daily_blogs.signal, "setitimer"), "requires POSIX interval timers")
    def test_topic_deadline_raises_and_restores_alarm_handler(self):
        import time
        original = daily_blogs.signal.getsignal(daily_blogs.signal.SIGALRM)
        self.assertFalse(issubclass(daily_blogs.TopicDeadlineExceeded, Exception))
        with self.assertRaises(daily_blogs.TopicDeadlineExceeded):
            with daily_blogs.topic_deadline(1):
                time.sleep(1.2)
        self.assertEqual(daily_blogs.signal.getsignal(daily_blogs.signal.SIGALRM), original)

    def test_cover_targets_checkpoint_is_atomic_and_sorted(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            target = Path(temp_dir) / "state" / "cover-targets.txt"
            daily_blogs.save_cover_targets(str(target), {"story-b", "story-a"})
            self.assertEqual(target.read_text(encoding="utf-8"), "story-a\nstory-b\n")
            self.assertFalse(target.with_name(target.name + ".tmp").exists())

    def test_progress_checkpoint_is_atomic_and_json_readable(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            target = Path(temp_dir) / "state" / "progress.json"
            daily_blogs.save_progress(str(target), {"topic": "AI", "status": "running"})
            self.assertEqual(
                __import__("json").loads(target.read_text(encoding="utf-8")),
                {"topic": "AI", "status": "running"},
            )
            self.assertFalse(target.with_name(target.name + ".tmp").exists())

    def test_autoblog_workflow_has_topic_deadline_and_progress_artifact(self):
        workflow = (ROOT / ".github" / "workflows" / "daily-blogs.yml").read_text(encoding="utf-8")
        self.assertIn("--topic-timeout 420", workflow)
        self.assertIn("AUTOBLOG_PROGRESS_FILE", workflow)
        self.assertIn("Preserve AutoBlog progress and partial drafts", workflow)
        self.assertIn("if: always()", workflow)

    def test_default_daily_full_article_target_is_fifteen(self):
        self.assertEqual(daily_blogs.DEFAULT_MAX_ARTICLES, 15)

    def test_existing_published_headlines_map_to_topics_without_autoblog_markers(self):
        cases = {
            "Global Trade and Tariffs Shape Supply Chains Amid Economic Growth and Friction":
                "global trade tariffs and supply chains",
            "Specialty Therapies and Utilization Surges Reshape Global Medicine Spending":
                "health systems and the cost of medicines",
            "Big Tech AI Spending Pressures Cash Flows as Multi-Billion Dollar Outlays Stun Wall Street":
                "tech earnings and AI capital spending",
        }
        for title, expected in cases.items():
            with self.subTest(title=title):
                self.assertEqual(daily_blogs.topic_from_title(title), expected)

    def test_selects_all_distinct_topics_by_default(self):
        topics = ["AI agents", "Global trade", "Health systems", "Climate response",
                  "AI agents", "Music economics", "Oil prices"]
        state = {"last": {"AI agents": "2026-12-24T08:00:00",
                          "Global trade": "2026-12-23T08:00:00"}}
        selected = daily_blogs.select_topics(topics, state)
        self.assertEqual(len(selected), 6)
        self.assertEqual(len(set(selected)), 6)
        self.assertIn("Health systems", selected)
        self.assertIn("Climate response", selected)

    def test_daily_selection_reserves_and_rotates_one_kenya_destination(self):
        topics = [
            "AI monetization",
            "Explore Kenya: Mombasa and Fort Jesus",
            "Explore Kenya: Diani Beach and Kisite-Mpunguti",
            "Climate response",
        ]
        state = {"last": {
            "Explore Kenya: Mombasa and Fort Jesus": "2026-12-28T08:00:00",
            "Explore Kenya: Diani Beach and Kisite-Mpunguti": "2026-12-27T08:00:00",
        }}
        selected = daily_blogs.select_topics(topics, state, 2)
        self.assertEqual(selected[0], "Explore Kenya: Diani Beach and Kisite-Mpunguti")
        self.assertEqual(len([x for x in selected if x.startswith("Explore Kenya:")]), 1)

    def test_first_unrun_destination_follows_editorial_rotation_order(self):
        topics = [
            "Explore Kenya: Mombasa Old Town and Fort Jesus",
            "Explore Kenya: Diani Beach",
            "Explore Kenya: Maasai Mara",
        ]
        selected = daily_blogs.select_topics(topics, {}, 1)
        self.assertEqual(selected, ["Explore Kenya: Mombasa Old Town and Fort Jesus"])

    def test_travel_topics_use_the_travel_category(self):
        self.assertEqual(daily_blogs.category_for_topic("Explore Kenya: Diani Beach"), "Travel")

    def test_travel_queries_prioritize_authoritative_kenyan_sources(self):
        queries = daily_blogs.auto_writer.build_queries(
            "Explore Kenya: Diani Beach and Kisite-Mpunguti", None, 4
        )
        self.assertTrue(any("kws.go.ke" in q for q in queries))
        self.assertTrue(any("tourkenya.go.ke" in q for q in queries))

    def test_travel_article_uses_its_own_prompt_template(self):
        with patch.object(daily_blogs.auto_writer, "load_template", return_value="<<TOPIC>> <<SOURCES>>") as load:
            with patch.object(daily_blogs.auto_writer.ra, "chat", return_value="draft"):
                result = daily_blogs.auto_writer.compose_article(
                    {}, "IronTeal Desk", "Explore Kenya: Diani Beach", "weekend guide", []
                )
        self.assertEqual(result, "draft")
        self.assertEqual(load.call_args.args[0], "travel-writer.txt")

    def test_travel_prompt_requires_best_places_and_a_reader_friendly_trip_plan(self):
        prompt = (ROOT / "research-kit" / "prompts" / "travel-writer.txt").read_text(encoding="utf-8")
        self.assertIn("Best places and experiences to explore", prompt)
        self.assertIn("Include a realistic one-day or weekend route", prompt)
        self.assertIn("vivid, place-specific opening", prompt)
        self.assertIn("never fabricate a sponsor", prompt.lower())
        self.assertIn("clearly labelled sponsored features", prompt)

    def test_daily_travel_rotation_includes_more_of_kenyas_nature_destinations(self):
        topics = (ROOT / "research-kit" / "topics.txt").read_text(encoding="utf-8")
        self.assertIn("Explore Kenya: Kakamega Forest", topics)
        self.assertIn("Explore Kenya: Meru National Park", topics)
        self.assertIn("Explore Kenya: Mount Elgon National Park", topics)

    def test_category_mapping_uses_existing_story_categories(self):
        self.assertEqual(daily_blogs.category_for_topic("health systems and medicines"), "Health")
        self.assertEqual(daily_blogs.category_for_topic("African infrastructure and trade"), "Business")
        self.assertEqual(daily_blogs.category_for_topic("climate disasters"), "World")
        self.assertEqual(daily_blogs.category_for_topic("AI agents in business workflows"), "Technology")

    def test_optional_cap_limits_topic_count(self):
        self.assertEqual(len(daily_blogs.select_topics(["AI", "AI", "Health", "Trade"], {}, 2)), 2)

    def test_all_topics_can_be_selected_when_count_is_zero(self):
        self.assertEqual(len(daily_blogs.select_topics(["AI", "Health", "Trade"], {}, 0)), 3)

    def test_reworking_submitted_draft_preserves_existing_headline(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            draft = Path(temp_dir) / "replacement.md"
            draft.write_text("# A new generated title\n\nUpdated article body.", encoding="utf-8")
            result = daily_blogs.preserve_existing_title(
                str(draft), "The original published headline"
            )
            self.assertEqual(
                Path(result).read_text(encoding="utf-8"),
                "# The original published headline\n\nUpdated article body.",
            )

    def test_topic_marker_is_parsed_without_truncating_spaces(self):
        note = "IRONTEAL_AUTOBLOG_V1 | date=2026-12-27 | topic=African infrastructure and trade | held"
        self.assertEqual(
            daily_blogs.topic_from_marker(note),
            "African infrastructure and trade",
        )

    def test_autoblog_marker_persists_stable_draft_key(self):
        note = daily_blogs.marker_note(
            "2026-12-25", "AI agents", {"passed": True, "word_count": 800,
            "source_count": 5, "supported_claims": 12}
        ) + " | draft_key=2026-12-25-ai-agents"
        self.assertIn("draft_key=2026-12-25-ai-agents", note)

    @patch.object(submit_story, "request")
    @patch.object(submit_story, "newsroom_body", return_value="A" * 500)
    @patch.object(submit_story, "parse_article", return_value=("Headline", "", "body"))
    def test_placeholder_headline_is_rejected_before_database_lookup(
        self, _parse, _body, mock_request
    ):
        with tempfile.TemporaryDirectory() as temp_dir:
            draft = Path(temp_dir) / "draft.md"
            draft.write_text("# Headline\n\nBody", encoding="utf-8")
            ok, message = submit_story.submit_file(
                "https://example.supabase.co", "test-secret", "admin-id",
                str(draft), "Technology", publish=True
            )
        self.assertFalse(ok)
        self.assertIn("placeholder or weak headline", message)
        mock_request.assert_not_called()

    @patch.object(submit_story, "request")
    @patch.object(submit_story, "newsroom_body", return_value="A" * 500)
    @patch.object(submit_story, "parse_article", return_value=(
        "A Properly Descriptive Technology Headline", "Dek", "body"
    ))
    def test_valid_headline_continues_to_duplicate_check(
        self, _parse, _body, mock_request
    ):
        mock_request.return_value = (200, [{"id": "existing-story"}])
        with tempfile.TemporaryDirectory() as temp_dir:
            draft = Path(temp_dir) / "draft.md"
            draft.write_text("# A Properly Descriptive Technology Headline\n\nBody", encoding="utf-8")
            ok, message = submit_story.submit_file(
                "https://example.supabase.co", "test-secret", "admin-id",
                str(draft), "Technology", publish=False
            )
        self.assertFalse(ok)
        self.assertIn("already in the newsroom", message)
        mock_request.assert_called_once()


if __name__ == "__main__":
    unittest.main()
