"""Offline regression tests for IronTeal cover sourcing.

All network calls are mocked. These tests never contact Supabase, Unsplash,
Pexels, or write to the website's cover files.
"""
import importlib.util
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from contextlib import ExitStack
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "fetch-covers.py"
SPEC = importlib.util.spec_from_file_location("fetch_covers", SCRIPT)
covers = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(covers)



class ProductionWorkflowSafetyTests(unittest.TestCase):
    def test_daily_news_defers_cover_database_patch_until_after_live_deployment(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github" / "workflows" / "daily-news.yml").read_text(encoding="utf-8")
        self.assertIn("--defer-db-patch", workflow)
        self.assertLess(
            workflow.index("Wait for Cloudflare deployment and verify the live site"),
            workflow.index("Assign verified cover URLs after Cloudflare deployment"),
        )
        patch_section = workflow.split("Assign verified cover URLs after Cloudflare deployment", 1)[1]
        self.assertIn("--patch-only", patch_section)
        self.assertIn("--repair-existing", patch_section)

    def test_backfill_is_manual_gated_and_publishes_assets_before_database_patch(self):
        workflow = (
            Path(__file__).resolve().parents[1]
            / ".github" / "workflows" / "refresh-story-covers.yml"
        ).read_text(encoding="utf-8")
        self.assertIn("workflow_dispatch:", workflow)
        self.assertNotIn("schedule:", workflow)
        self.assertIn('test "$(head -n 1 ops/cover-repair-request-2027-01-02.txt)" = "ACTIVATE"', workflow)
        self.assertIn("github.event_name == 'workflow_dispatch'", workflow)
        self.assertIn("group: site-writes", workflow)
        publish = workflow.index("Publish cover files and attribution manifest first")
        patch = workflow.index("Update only the targeted story cover URLs after assets are published")
        self.assertLess(publish, patch)

    def test_autoblog_cover_urls_are_patched_only_after_live_deployment(self):
        workflow = (
            Path(__file__).resolve().parents[1]
            / ".github" / "workflows" / "daily-blogs.yml"
        ).read_text(encoding="utf-8")
        prepare = workflow.index("--defer-db-patch")
        deploy = workflow.index("Wait for Cloudflare deployment and verify the live site")
        patch = workflow.index("Assign AutoBlog cover URLs after successful asset deployment")
        self.assertLess(prepare, deploy)
        self.assertLess(deploy, patch)
        self.assertIn("--patch-only", workflow[patch:])
        self.assertIn('report["unresolved_count"]', workflow[patch:])

    def test_autoblog_installs_pillow_before_optional_cover_localization(self):
        workflow = (
            Path(__file__).resolve().parents[1]
            / ".github" / "workflows" / "daily-blogs.yml"
        ).read_text(encoding="utf-8")
        self.assertLess(
            workflow.index("Install image processing for optional cover localization"),
            workflow.index("Localize curated licensed covers to first-party assets"),
        )
        self.assertIn(
            "python -m pip install --quiet pillow",
            workflow.split("Install image processing for optional cover localization", 1)[1].split("      - name:", 1)[0],
        )

class SkipExistingCoverVerificationTests(unittest.TestCase):
    def test_skip_flag_avoids_network_probes_for_existing_archive_images(self):
        rows = [
            {"id": "one", "title": "One", "category": "News", "cover_url": "https://cdn.test/one.jpg"},
            {"id": "two", "title": "Two", "category": "News", "cover_url": "https://cdn.test/two.jpg"},
        ]
        with patch.dict(os.environ, {}, clear=True), patch.object(covers, "get_json", return_value=rows), patch.object(
            covers, "verify_public_cover"
        ) as verify:
            result = covers.story_targets(
                "https://example.supabase.co", "anon-key",
                verify_existing=False,
            )
        self.assertEqual(len(result), 2)
        verify.assert_not_called()


    def test_skip_flag_does_not_reprobe_existing_external_manifest_cover(self):
        entry = {
            "url": "https://cdn.test/already-assigned.jpg",
            "provider": "Wikimedia",
            "creator": "Test creator",
            "license": "CC BY 4.0",
            "landing": "https://commons.wikimedia.org/wiki/File:Test.jpg",
        }
        with patch.object(covers, "verify_public_cover") as verify:
            needs_refresh = covers.cover_needs_refresh(
                "story-existing", {"story-existing": entry}, "/tmp/covers",
                verify_existing=False,
            )
        self.assertFalse(needs_refresh)
        verify.assert_not_called()

class SelectedCoverVerificationTests(unittest.TestCase):
    def test_selected_cover_pass_does_not_probe_unrelated_archive_images(self):
        rows = [
            {"id": "selected-id", "title": "Selected", "category": "News", "cover_url": "https://cdn.test/selected.jpg"},
            {"id": "unrelated-id", "title": "Unrelated", "category": "News", "cover_url": "https://cdn.test/unrelated.jpg"},
        ]
        with patch.dict(os.environ, {}, clear=True), patch.object(covers, "get_json", return_value=rows), patch.object(
            covers, "verify_public_cover"
        ) as verify:
            result = covers.story_targets(
                "https://example.supabase.co", "anon-key",
                only_keys={"story-selected-id"},
            )
        self.assertEqual(len(result), 2)
        verify.assert_called_once_with("https://cdn.test/selected.jpg", timeout=6)


class AutomatedCoverWorkflowTests(unittest.TestCase):
    def test_local_downloadable_providers_are_tried_before_unsplash_hotlinks(self):
        self.assertEqual(
            [name for name, _provider in covers.PROVIDERS],
            ["Wikimedia", "Openverse", "Pexels", "Unsplash"],
        )

    def test_scheduled_publisher_assigns_covers_before_exporting_pages(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github" / "workflows" / "scheduled.yml").read_text(encoding="utf-8")
        self.assertLess(
            workflow.index("Find and stage matching covers for newly published scheduled stories"),
            workflow.index("Generate full article pages for every published story"),
        )
        self.assertIn("--patch-only --repair-existing", workflow)

    def test_hourly_headline_refresh_rebuilds_the_public_newsletter(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github" / "workflows" / "refresh-headlines.yml").read_text(encoding="utf-8")
        self.assertIn("Rebuild the public newsletter with the latest story covers", workflow)
        self.assertIn("git add news.json archive newsletter", workflow)

    def test_cover_scheduler_reserves_the_1045_to_1115_nairobi_finalization_window(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github" / "workflows" / "scheduled.yml").read_text(encoding="utf-8")
        self.assertIn('cron: "0,15,30 7 * * *"', workflow)
        self.assertIn('cron: "15,30,45 8 * * *"', workflow)
        self.assertNotIn('cron: "*/15 * * * *"', workflow)

    def test_hourly_headlines_run_five_minutes_after_the_hour(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github" / "workflows" / "refresh-headlines.yml").read_text(encoding="utf-8")
        self.assertIn('cron: "5 * * * *"', workflow)

    def test_daily_finalizer_has_nairobi_11am_deadline_and_full_live_audit(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github" / "workflows" / "daily-finalization.yml").read_text(encoding="utf-8")
        self.assertIn('cron: "35 7 * * *"', workflow)
        self.assertIn("cloudflare-live-smoke.yml", workflow)
        self.assertIn("python scripts/publish-scheduled.py", workflow)
        self.assertIn("--max 40 --budget 360", workflow)
        self.assertIn("final-cover-patch.json", workflow)
        self.assertNotIn("workflow_run:", workflow)


class PhotoIdentityTests(unittest.TestCase):
    def test_wikimedia_image_urls_remain_distinct_when_landing_paths_match(self):
        first = {
            "url": "https://upload.wikimedia.org/wikipedia/commons/a/aa/first.jpg",
            "landing": "https://commons.wikimedia.org/w/index.php?curid=1",
        }
        second = {
            "url": "https://upload.wikimedia.org/wikipedia/commons/b/bb/second.jpg",
            "landing": "https://commons.wikimedia.org/w/index.php?curid=2",
        }
        self.assertNotEqual(covers.candidate_identity(first), covers.candidate_identity(second))

    def test_photo_identity_ignores_query_parameters(self):
        self.assertEqual(
            covers.photo_identity("https://images.example/photo.jpg?size=large"),
            covers.photo_identity("https://images.example/photo.jpg?size=small"),
        )

    def test_photo_identity_keeps_different_image_paths_distinct(self):
        self.assertNotEqual(
            covers.photo_identity("https://images.example/photo-one.jpg"),
            covers.photo_identity("https://images.example/photo-two.jpg"),
        )


class UnsplashTests(unittest.TestCase):
    @patch.dict(os.environ, {"UNSPLASH_ACCESS_KEY": "test-key"}, clear=False)
    @patch.object(covers, "get_json")
    def test_unsplash_keeps_hotlink_and_attribution_metadata(self, mock_json):
        mock_json.return_value = {
            "results": [{
                "urls": {"regular": "https://images.unsplash.com/photo-test", "full": "https://images.unsplash.com/photo-full"},
                "width": 1600,
                "height": 900,
                "user": {"name": "A Photographer", "links": {"html": "https://unsplash.com/@photographer"}},
                "links": {
                    "html": "https://unsplash.com/photos/example",
                    "download_location": "https://api.unsplash.com/photos/example/download"
                },
                "alt_description": "Newsroom desk"
            }]
        }

        result = covers.unsplash("newsroom desk")

        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["url"], "https://images.unsplash.com/photo-test")
        self.assertEqual(result[0]["creator"], "A Photographer")
        self.assertEqual(result[0]["creator_url"], "https://unsplash.com/@photographer")
        self.assertEqual(result[0]["landing"], "https://unsplash.com/photos/example")
        self.assertTrue(result[0]["download_location"].endswith("/download"))
        self.assertEqual(result[0]["provider"], "Unsplash")
        self.assertNotIn("file", result[0])

    @patch.dict(os.environ, {"UNSPLASH_ACCESS_KEY": "test-key"}, clear=False)
    @patch.object(covers, "get")
    def test_selected_photo_download_event_is_tracked(self, mock_get):
        candidate = {
            "download_location": "https://api.unsplash.com/photos/example/download"
        }

        covers.track_unsplash_download(candidate)

        mock_get.assert_called_once_with(
            candidate["download_location"],
            {"Authorization": "Client-ID test-key"},
            provider="Unsplash"
        )


class ExternalLicensedCoverTests(unittest.TestCase):
    def test_external_licensed_image_can_replace_a_missing_local_copy(self):
        entry = {
            "url": "https://thumb.wikimedia.org/example/thumb.jpg",
            "original_url": "https://upload.wikimedia.org/example/original.jpg",
            "creator": "Photo creator",
            "license": "CC BY 2.0",
            "license_url": "https://creativecommons.org/licenses/by/2.0/",
            "landing": "https://commons.wikimedia.org/wiki/File:Example.jpg",
            "provider": "Wikimedia Commons",
        }
        with patch.object(covers, "verify_public_cover") as verify:
            self.assertFalse(covers.cover_needs_refresh(
                "story-example", {"story-example": entry}, "/missing/covers"
            ))
            verify.assert_called_once_with(entry["original_url"], timeout=6)

    def test_external_cover_url_requires_complete_attribution(self):
        entry = {
            "url": "https://upload.wikimedia.org/example/original.jpg",
            "provider": "Wikimedia Commons",
            "license": "CC BY 2.0",
        }
        self.assertEqual(covers.public_cover_url(entry, "https://ironteal.pages.dev"), "")

    def test_external_cover_uses_original_image_url_when_attributed(self):
        entry = {
            "url": "https://thumb.wikimedia.org/example/thumb.jpg",
            "original_url": "https://upload.wikimedia.org/example/original.jpg",
            "creator": "Photo creator",
            "license": "CC BY 2.0",
            "landing": "https://commons.wikimedia.org/wiki/File:Example.jpg",
            "provider": "Wikimedia Commons",
        }
        self.assertEqual(
            covers.public_cover_url(entry, "https://ironteal.pages.dev"),
            entry["original_url"],
        )


class CoverRetryTests(unittest.TestCase):
    def test_duplicate_detection_uses_image_url_not_shared_wikimedia_landing(self):
        manifest = {
            "story-one": {
                "url": "https://upload.wikimedia.org/wikipedia/commons/a/aa/first.jpg",
                "landing": "https://commons.wikimedia.org/w/index.php?curid=1",
            },
            "story-two": {
                "url": "https://upload.wikimedia.org/wikipedia/commons/b/bb/second.jpg",
                "landing": "https://commons.wikimedia.org/w/index.php?curid=2",
            },
        }
        self.assertEqual(covers.duplicate_story_cover_keys(manifest), set())

    def test_duplicate_detection_flags_same_image_url(self):
        manifest = {
            "story-one": {"url": "https://images.example/photo.jpg?size=large"},
            "story-two": {"url": "https://images.example/photo.jpg?size=small"},
        }
        self.assertEqual(covers.duplicate_story_cover_keys(manifest), {"story-two"})

    @patch.object(covers.urllib.request, "urlopen")
    def test_deployed_local_cover_must_return_image_bytes(self, mock_urlopen):
        response = mock_urlopen.return_value.__enter__.return_value
        response.status = 206
        response.headers = {"Content-Type": "image/jpeg"}
        response.read.return_value = b"\\xff"
        covers.verify_public_cover("https://ironteal.pages.dev/covers/story-1.jpg")
        request = mock_urlopen.call_args.args[0]
        self.assertEqual(request.get_header("Range"), "bytes=0-1")

    @patch.object(covers.urllib.request, "urlopen")
    def test_deployed_cover_rejects_non_image_response(self, mock_urlopen):
        response = mock_urlopen.return_value.__enter__.return_value
        response.status = 200
        response.headers = {"Content-Type": "text/html"}
        response.read.return_value = b"<"
        with self.assertRaises(RuntimeError):
            covers.verify_public_cover("https://ironteal.pages.dev/covers/story-1.jpg")

    def test_save_cover_skips_non_image_provider_payload_without_aborting(self):
        fake_image = types.ModuleType("PIL")
        fake_image.Image = types.SimpleNamespace(
            open=lambda _stream: (_ for _ in ()).throw(OSError("not an image"))
        )
        candidate = {
            "url": "https://images.example/provider-response",
            "width": 1600,
            "height": 900,
            "alt": "AI data centre servers",
        }
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(covers, "COVERS_DIR", temp_dir), \
                 patch.object(covers, "fetch_image", return_value=b"<html>rate limited</html>"), \
                 patch.dict(sys.modules, {"PIL": fake_image}):
                result = covers.save_cover(candidate, "story-invalid-image")
            self.assertIsNone(result)
            self.assertFalse((Path(temp_dir) / "story-invalid-image.jpg").exists())

    def test_manifest_entry_without_url_is_retried(self):
        self.assertTrue(covers.cover_needs_refresh(
            "story-1", {"story-1": {"provider": "Wikimedia"}},
            "/tmp/covers"
        ))

    def test_missing_local_asset_is_retried(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            self.assertTrue(covers.cover_needs_refresh(
                "story-1", {"story-1": {"provider": "Openverse", "url": "https://example.test/a.jpg"}},
                temp_dir
            ))

    def test_valid_unsplash_hotlink_does_not_need_local_asset(self):
        self.assertFalse(covers.cover_needs_refresh(
            "story-1", {"story-1": {"provider": "Unsplash", "url": "https://images.unsplash.com/photo-test"}},
            "/tmp/covers"
        ))

    def test_force_refreshes_existing_cover(self):
        self.assertTrue(covers.cover_needs_refresh(
            "story-1", {"story-1": {"provider": "Unsplash", "url": "https://images.unsplash.com/photo-test"}},
            "/tmp/covers", force=True
        ))


class PublishedStoryTests(unittest.TestCase):
    def test_all_current_cover_repair_topics_have_specific_search_queries(self):
        titles = [
            "Enterprise AI Stumbles on Oversight Costs and Opaque Returns Despite Surging Adoption",
            "Today’s Wordle answer and hints for #2017 on December 27",
            "De Zerbi says Tottenham must spend in January to keep up with competition",
            "Musalia Mudavadi Convenes Western Kenya Leaders at Bukhungu III to Define Political Path for 2027",
            "Sérgio Dias Announces Retirement from Music Following Neurological Diagnosis",
            "The New York Times' Wordle has a homey theme for Christmas Eve",
            "A Horrible Flu Season Arrives Early as Vaccination Rates Lag",
            "AI Integration Strains Newsroom Independence as Market Pressures Mount",
            "AI Monetization Strategies at Big Tech Companies Face Scrutiny and Rising Costs",
            "Central Bank Interest Rate Decisions Diverge as Global Authorities Navigate Inflation Pressures",
            "Global Trade and Tariffs Shape Supply Chains Amid Economic Growth and Friction",
            "Enterprise AI Agent Investments Surge as Workflow Automation Demands Challenge Legacy Systems",
            "Media and Publishing Economics Shift as AI Alters Revenue Models and Workforce Demand",
            "Specialty Therapies and Utilization Surges Reshape Global Medicine Spending",
            "African Trade and Infrastructure Face Cross-Border Hurdles Despite Capital Inflows",
            "Big Tech AI Spending Pressures Cash Flows as Multi-Billion Dollar Outlays Stun Wall Street",
            "Escalating Energy Costs Strain Consumers as Bottlenecks and Conflicting Forecasts Limit Relief",
            "Global Extreme Weather Drives Disaster Response Overhaul",
        ]
        for title in titles:
            with self.subTest(title=title):
                self.assertTrue(covers.story_query(title, "Technology"))

    def test_current_december_30_unresolved_stories_have_distinct_subject_queries(self):
        cases = {
            "Mombasa: A Coastal City Where Heritage, Wildlife and the Indian Ocean Meet": "Fort Jesus Mombasa",
            "Climate Disasters Expose Deep Response Limits as Global Costs and Human Toll Mount": "climate disaster relief workers",
            "Cross-Border Logistics and Infrastructure Gaps Threaten African Free Trade Ambitions": "African cargo port containers",
            "Vatican Welcomes Six-Month-Old Chow Chow Puppy Named Max to the Papal Household": "white chow chow puppy",
            "Wartime Letters Reveal Resilience and Loneliness as Britain Edges Toward a Prewar Footing": "handwritten wartime letters",
            "Wordle Puzzle #2020 Solution Revealed for December 30, 2026": "Wordle style letter tiles",
            "Managing Website Access and Blocking Unwanted Content in Google Chrome": "Google Chrome browser settings",
            "Four Cyberattacks on Asian Banks Lead to Unauthorized Transfers Totaling Twenty Million Dollars": "bank cybersecurity",
            "Legendary German-Born Israeli Photojournalist and Longtime Magnum Member Micha Bar-Am Dies at Age 96": "Micha Bar Am photojournalist",
            "Russian Missile Attack Hits Kyiv Hours Before Scheduled New Year Ceasefire": "Kyiv damaged residential buildings",
            "Everton Left to Rue Missed Chances as Goalless Draw Stalls Manchester City’s Momentum": "Everton Manchester City football",
            "Nagoya University Researchers Develop New Method to Produce and Purify mRNA Without DNA Templates": "mRNA molecular biology",
            "Jennifer Lopez Shares Cheeky Christmas Gift on TikTok Featuring NSFW Gumball Poodle Socks": "festive Christmas novelty socks",
            "Arizona Defeats Duke 24-14 in The Onion Holiday Bowl Amid Satirical Shenanigans": "Holiday Bowl American football",
            "Stoke Rise to Second in Sky Bet Championship After Defeating Relegation-Threatened Bristol City 3-0": "Stoke City Bristol City",
            "Understanding the Hidden Meanings Behind White and Colored USB Ports on Devices": "USB port colors",
            "Trump Warns Patience With Cuba Is Not Unlimited After U.S. Strikes Spark International Condemnation": "Donald Trump White House press conference",
            "Russian Forces Strike Kyiv With Missiles Hours Before Planned New Year Truce": "Kyiv damaged apartment block",
        }
        for title, expected in cases.items():
            with self.subTest(title=title):
                queries = covers.story_query(title, "World")
                self.assertTrue(queries)
                self.assertIn(expected.lower(), " ".join(queries).lower())

    def test_story_query_does_not_fall_back_to_generic_category_images(self):
        queries = covers.story_query(
            "AI adoption inside public relations agencies", "Business"
        )
        self.assertEqual(queries, ["AI adoption inside public relations"])

    def test_story_without_headline_can_use_category_fallback(self):
        self.assertEqual(covers.story_query("", "Business"), ["business meeting office"])

    def test_recent_unresolved_story_titles_have_subject_specific_cover_queries(self):
        cases = {
            "How to block apps from using mobile data on your Android phone": "Android phone",
            "Contentious Hull equaliser earns draw with Liverpool": "Hull City Liverpool",
            "Today’s Wordle answer and hints for #2017 on December 27": "word puzzle",
            "Big Tech Faces Revenue Reckoning as AI Capital Spending Surges": "AI data center",
            "How long parents sleep predicts how long their children later sleep, study finds": "parent child",
            "Massive Investments Transform Global Power Systems and Renewable Integration": "wind turbines",
            "Enterprise Security and Consumer Privacy Face Escalating Pressures From AI Adoption and Rapid Threat Evolution": "cybersecurity computer",
            "African Public Health Innovation and Access to Essential Medicines": "public health Africa",
            "Media and Publishing Economics Shift as AI Alters Revenue Models and Workforce Demand": "newspaper printing press",
            "The New York Times' Wordle has a homey theme for Christmas Eve": "Christmas word puzzle",
            "AI regulation and policy affecting technology firms": "AI regulation",
            "Global AI Regulation Expands as Over One Thousand Policy Initiatives Impose Technical Deadlines": "AI policy conference",
        }
        for title, expected in cases.items():
            with self.subTest(title=title):
                queries = covers.story_query(title, "Technology")
                self.assertTrue(queries)
                self.assertIn(expected.lower(), " ".join(queries).lower())

    @patch.dict(os.environ, {}, clear=True)
    @patch.object(covers, "verify_public_cover")
    @patch.object(covers, "get_json")
    def test_broken_cover_audit_checks_every_published_story(self, mock_json, mock_verify):
        rows = [
            {"id": "story-%d" % index, "title": "Story %d" % index,
             "category": "Business", "cover_url": "https://images.example/%d.jpg" % index,
             "published_at": "2026-12-27T00:00:00Z"}
            for index in range(75)
        ]
        mock_json.return_value = rows
        covers.BROKEN_STORY_COVER_KEYS.clear()
        covers.story_targets("https://example.supabase.co", "anon-key")
        self.assertEqual(mock_verify.call_count, 75)

    @patch.dict(os.environ, {}, clear=True)
    @patch.object(covers, "get_json")
    def test_published_story_lookup_paginates_beyond_first_page(self, mock_json):
        first_page = [
            {"id": "story-%d" % index, "title": "Story %d" % index,
             "category": "Business", "cover_url": ""}
            for index in range(1000)
        ]
        second_page = [
            {"id": "older-story", "title": "Older story",
             "category": "Technology", "cover_url": ""}
        ]
        mock_json.side_effect = [first_page, second_page]

        rows = covers.story_targets("https://example.supabase.co", "anon-key")

        self.assertEqual(len(rows), 1001)
        self.assertEqual(rows[0][0], "story-story-0")
        self.assertEqual(rows[-1][0], "story-older-story")
        self.assertEqual(mock_json.call_count, 2)
        self.assertIn("limit=1000&offset=0", mock_json.call_args_list[0].args[0])
        self.assertIn("limit=1000&offset=1000", mock_json.call_args_list[1].args[0])

    @patch.dict(os.environ, {}, clear=True)
    def test_dry_run_does_not_write_files_or_track_downloads(self):
        candidate = {
            "url": "https://images.unsplash.com/photo-sample",
            "width": 1600,
            "height": 900,
            "creator": "Sample Photographer",
            "creator_url": "https://unsplash.com/@sample",
            "landing": "https://unsplash.com/photos/sample",
            "download_location": "https://api.unsplash.com/photos/sample/download",
            "provider": "Unsplash",
            "license": "Unsplash License",
            "license_url": "https://unsplash.com/license",
            "alt": "Business newsroom",
        }
        with tempfile.TemporaryDirectory() as temp_dir:
            with ExitStack() as stack:
                stack.enter_context(patch.object(covers, "read_project_config", return_value=("", "")))
                stack.enter_context(patch.object(covers, "story_targets", return_value=[
                    ("story-sample", "Sample newsroom story", "business newsroom")
                ]))
                stack.enter_context(patch.object(covers, "research_targets", return_value=[]))
                stack.enter_context(patch.object(covers, "reuse_research_covers"))
                stack.enter_context(patch.object(
                    covers, "PROVIDERS", [("Unsplash", lambda query: [candidate])]
                ))
                track = stack.enter_context(patch.object(covers, "track_unsplash_download"))
                stack.enter_context(patch.object(covers.time, "sleep"))
                stack.enter_context(patch.object(sys, "argv", [
                    "fetch-covers.py", "--dry-run", "--max", "1",
                    "--site-dir", temp_dir
                ]))
                covers.main()

            track.assert_not_called()
            self.assertFalse((Path(temp_dir) / "covers.json").exists())
            self.assertFalse((Path(temp_dir) / "covers").exists())



class TargetedAutoBlogCoverTests(unittest.TestCase):
    def test_autoblog_draft_key_is_extracted_from_editor_note(self):
        note = "IRONTEAL_AUTOBLOG_V1 | date=2026-12-25 | topic=AI | held | draft_key=2026-12-25-ai"
        self.assertEqual(covers.draft_key_from_note(note), "2026-12-25-ai")

    def test_cover_matching_uses_stable_draft_key_when_headline_changes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            articles = root / "articles"
            covers_dir = root / "covers"
            articles.mkdir()
            covers_dir.mkdir()
            (articles / "selected-draft.md").write_text(
                "# Original generated headline\n\nDraft body", encoding="utf-8"
            )
            (covers_dir / "selected-draft.jpg").write_bytes(b"licensed-image")
            old_articles, old_covers = covers.ARTICLES, covers.COVERS_DIR
            covers.ARTICLES, covers.COVERS_DIR = str(articles), str(covers_dir)
            try:
                manifest = {
                    "selected-draft": {
                        "url": "https://images.example/selected.jpg",
                        "creator": "Photographer",
                        "license": "CC BY",
                        "landing": "https://source.example/selected",
                        "provider": "Openverse",
                        "title": "Original generated headline",
                    }
                }
                targets = [
                    ("story-123", "Editor corrected headline is now different", [],
                     "selected-draft")
                ]
                copied = covers.reuse_research_covers(
                    targets, manifest, only_keys={"selected-draft"}
                )
                self.assertEqual(copied, 1)
                self.assertEqual(manifest["story-123"]["reused_from"], "selected-draft")
                self.assertTrue((covers_dir / "story-123.jpg").is_file())
            finally:
                covers.ARTICLES, covers.COVERS_DIR = old_articles, old_covers

    def test_unsplash_cover_reuse_preserves_hotlink_without_copying(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            articles, covers_dir = root / "articles", root / "covers"
            articles.mkdir()
            covers_dir.mkdir()
            (articles / "draft.md").write_text("# Original headline\n", encoding="utf-8")
            old_articles, old_covers = covers.ARTICLES, covers.COVERS_DIR
            covers.ARTICLES, covers.COVERS_DIR = str(articles), str(covers_dir)
            try:
                manifest = {"draft": {
                    "url": "https://images.unsplash.com/photo-test",
                    "provider": "Unsplash", "title": "Original headline",
                    "license": "Unsplash License", "landing": "https://unsplash.com/photos/test"
                }}
                copied = covers.reuse_research_covers(
                    [("story-456", "Changed editorial title", [], "draft")],
                    manifest, only_keys={"draft"}
                )
                self.assertEqual(copied, 1)
                self.assertEqual(manifest["story-456"]["url"], "https://images.unsplash.com/photo-test")
                self.assertNotIn("file", manifest["story-456"])
                self.assertFalse((covers_dir / "story-456.jpg").exists())
            finally:
                covers.ARTICLES, covers.COVERS_DIR = old_articles, old_covers

    def test_cover_reuse_only_touches_selected_draft_and_matching_story(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            articles = root / "articles"
            covers_dir = root / "covers"
            articles.mkdir()
            covers_dir.mkdir()
            (articles / "selected-draft.md").write_text(
                "# Selected headline\n\nDraft body", encoding="utf-8"
            )
            (articles / "unrelated-draft.md").write_text(
                "# Unrelated headline\n\nDraft body", encoding="utf-8"
            )
            (covers_dir / "selected-draft.jpg").write_bytes(b"licensed-image")
            (covers_dir / "unrelated-draft.jpg").write_bytes(b"unrelated-image")

            old_articles, old_covers = covers.ARTICLES, covers.COVERS_DIR
            covers.ARTICLES, covers.COVERS_DIR = str(articles), str(covers_dir)
            try:
                manifest = {
                    "selected-draft": {
                        "url": "https://images.example/selected.jpg",
                        "creator": "Photographer",
                        "license": "CC BY",
                        "landing": "https://source.example/selected",
                        "provider": "Openverse",
                        "title": "Selected headline",
                    },
                    "unrelated-draft": {
                        "url": "https://images.example/unrelated.jpg",
                        "creator": "Photographer",
                        "license": "CC BY",
                        "landing": "https://source.example/unrelated",
                        "provider": "Openverse",
                        "title": "Unrelated headline",
                    },
                }
                targets = [
                    ("story-selected", "Selected headline", []),
                    ("story-unrelated", "Unrelated headline", []),
                ]
                copied = covers.reuse_research_covers(
                    targets, manifest, only_keys={"selected-draft"}
                )
                self.assertEqual(copied, 1)
                self.assertIn("story-selected", manifest)
                self.assertNotIn("story-unrelated", manifest)
                self.assertTrue((covers_dir / "story-selected.jpg").is_file())
                self.assertFalse((covers_dir / "story-unrelated.jpg").exists())
            finally:
                covers.ARTICLES, covers.COVERS_DIR = old_articles, old_covers


class AllStoryStatusesTests(unittest.TestCase):
    @patch.dict(os.environ, {"SUPABASE_SERVICE_KEY": "service-test"}, clear=True)
    @patch.object(covers, "get_json")
    def test_cover_targets_include_drafts_and_returned_stories(self, mock_json):
        mock_json.side_effect = [
            [],
            [],
            [
                {"id": "draft-1", "title": "Draft story", "category": "Business",
                 "cover_url": "", "editor_note": ""},
                {"id": "returned-1", "title": "Returned story", "category": "World",
                 "cover_url": "", "editor_note": ""},
            ],
        ]

        rows = covers.story_targets("https://example.supabase.co", "anon-key")

        self.assertEqual(
            [row[0] for row in rows],
            ["story-draft-1", "story-returned-1"],
        )
        self.assertIn("or=(cover_url.is.null,cover_url.eq.)", mock_json.call_args_list[2].args[0])
        self.assertNotIn("status=in.", mock_json.call_args_list[2].args[0])


if __name__ == "__main__":
    unittest.main()


class StorySpecificQueryTests(unittest.TestCase):
    def test_previously_unresolved_stories_get_subject_specific_queries(self):
        cases = {
            "African Infrastructure and Cross-Border Trade Impediments Stifle Regional Markets": "African port cargo freight railway infrastructure",
            "Oil Prices and Energy Markets Face Uncertainty Following Geopolitical Shocks": "oil refinery petroleum storage tanks",
            "Dutch court bans sale of Meta smart glasses over personal privacy concerns": "Meta Ray Ban smart glasses wearable camera",
            "Clint Eastwood: The Man with No Name who became a giant of American cinema": "Clint Eastwood actor portrait",
            "Six Arrested Over Murder of 85-Year-Old Narok Businessman in Land Dispute": "Kenya police officers law enforcement",
            "AVEVA and Saab Partner to Develop AI-Powered Intelligent Shipyards": "Saab shipyard shipbuilding industrial automation",
            "Ange Postecoglou Wins First Trophy With Al-Nassr in Saudi Super Cup Final": "Ange Postecoglou football manager portrait",
            "Lazio Wins Italian Super Cup": "SS Lazio football team players",
            "Clint Eastwood Ran for Carmel Mayor to Make Ice Cream Great Again": "Clint Eastwood Carmel mayor portrait",
            "US Homeland Security Orders Somali Refugees to Leave Country or Deportation": "United States immigration federal building",
            "Sérgio Dias Announces Retirement from Music Following Neurological Diagnosis": "Sergio Dias",
            "Gallows Reunite With Frank Carter for Two New Singles and Brixton Academy Show": "Gallows Frank Carter punk band live performance",
            "ACCA Warns Human Judgment Must Lead as Autonomous AI Enters Financial Systems": "accountants financial analysis office computers",
            "Wordle Puzzle 2010 Challenges Solvers With Rare Consonant on December 20": "five letter word puzzle letter tiles",
            "Barcelona Rejects Massive Bid for Yamal and Details Haaland Pursuit": "Lamine Yamal FC Barcelona football",
            "How to Adjust Your Apple Watch Vibration Intensity": "Apple Watch smartwatch closeup wrist",
            "Venezuela’s Rodríguez Announces Pardons Affecting About 1,200 People": "Venezuela National Assembly building Caracas",
        }
        for title, expected in cases.items():
            with self.subTest(title=title):
                queries = covers.story_query(title, "News")
                self.assertTrue(queries)
                self.assertEqual(queries[0], expected)
                self.assertGreaterEqual(len(queries), 2)


class CoverMatchingRecoveryTests(unittest.TestCase):
    def test_exact_token_scoring_does_not_match_substrings(self):
        self.assertEqual(covers.score({"alt": "starfish on a beach"}, "Star"), 0)

    def test_unrelated_ranked_provider_photo_is_rejected(self):
        candidate = {"alt": "a white surfboard sitting on top of a metal pole"}
        self.assertFalse(covers.candidate_matches_query(
            candidate, "SpaceX Starlink Ukraine", "Unsplash"
        ))

    def test_relevant_photo_is_accepted(self):
        candidate = {"alt": "SpaceX Starlink satellite terminal in Ukraine"}
        self.assertTrue(covers.candidate_matches_query(
            candidate, "SpaceX Starlink Ukraine", "Unsplash"
        ))

    def test_wikimedia_accepts_one_relevant_file_title_token(self):
        candidate = {"title": "File:Central Bank of Kenya headquarters.jpg"}
        self.assertTrue(covers.candidate_matches_query(
            candidate, "central bank monetary policy committee meeting", "Wikimedia"
        ))

    def test_wikimedia_is_tried_before_rate_limited_openverse(self):
        names = [name for name, _ in covers.PROVIDERS]
        self.assertLess(names.index("Wikimedia"), names.index("Openverse"))

    def test_candidates_without_descriptive_metadata_are_rejected(self):
        for provider in ("Pexels", "Unsplash", "Wikimedia", "Openverse"):
            with self.subTest(provider=provider):
                self.assertFalse(covers.candidate_matches_query({}, "Kenya safari", provider))

    def test_candidate_must_match_at_least_two_subject_terms(self):
        self.assertTrue(covers.candidate_matches_query(
            {"alt": "Kenya safari landscape with elephants"},
            "Kenya safari", "Pexels"
        ))
        self.assertFalse(covers.candidate_matches_query(
            {"alt": "Per-capita energy-related carbon dioxide emissions map"},
            "U.S. Energy Information Administration Raises", "Wikimedia"
        ))
        self.assertFalse(covers.candidate_matches_query(
            {"alt": "Jennifer Smith on World Economic Forum"},
            "Global Climate Disasters Drive Economic", "Wikimedia"
        ))

    def test_placeholder_headline_does_not_get_a_category_photo(self):
        self.assertEqual(covers.story_query("Headline", "Business"), [])
        self.assertEqual(covers.story_query("Untitled draft", "Technology"), [])

    def test_duplicate_story_covers_are_detected_but_draft_reuse_is_ignored(self):
        manifest = {
            "draft-article-a": {
                "landing": "https://photos.example.test/photo-a"
            },
            "story-a": {
                "landing": "https://photos.example.test/photo-a"
            },
            "story-b": {
                "landing": "https://photos.example.test/photo-a"
            },
            "story-c": {
                "url": "https://photos.example.test/photo-c.jpg"
            },
        }
        self.assertEqual(
            covers.duplicate_story_cover_keys(manifest),
            {"story-b"}
        )

    def test_duplicate_story_cover_is_queued_for_refresh(self):
        manifest = {
            "story-a": {"provider": "Unsplash", "url": "https://images.unsplash.com/photo-a"},
            "story-b": {"provider": "Unsplash", "url": "https://images.unsplash.com/photo-a"},
        }
        self.assertTrue(covers.cover_needs_refresh(
            "story-b", manifest, "/tmp/covers",
            duplicate_keys={"story-b"}
        ))

    def test_corrupt_local_cover_is_queued_for_refresh(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            cover_path = Path(temp_dir) / "story-1.jpg"
            cover_path.write_bytes(b"not an image")
            self.assertTrue(covers.cover_needs_refresh(
                "story-1",
                {"story-1": {"provider": "Openverse", "url": "https://example.test/photo.jpg"}},
                temp_dir
            ))

    def test_valid_local_jpeg_does_not_need_refresh(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            cover_path = Path(temp_dir) / "story-1.jpg"
            cover_path.write_bytes(bytes([255, 216, 255, 224]) + b"valid-jpeg-payload")
            self.assertFalse(covers.cover_needs_refresh(
                "story-1",
                {"story-1": {"provider": "Openverse", "url": "https://example.test/photo.jpg"}},
                temp_dir
            ))

    @patch.dict(os.environ, {"SUPABASE_SERVICE_KEY": "service-test"}, clear=True)
    @patch.object(covers, "get_json")
    def test_story_targets_select_autoblog_rows_by_stable_draft_key(self, mock_json):
        mock_json.side_effect = [
            [{"id": "story-42", "title": "Diani Beach Weekend Guide",
              "category": "Travel", "cover_url": ""}],
            [{"id": "story-42", "title": "Diani Beach Weekend Guide",
              "category": "Travel", "cover_url": "",
              "editor_note": "IRONTEAL_AUTOBLOG_V1 | date=2026-12-29 | topic=Explore Kenya: Diani Beach | held | draft_key=2026-12-29-diani"}],
            [],
        ]
        targets = covers.story_targets(
            "https://example.supabase.co", "anon-key",
            only_keys={"2026-12-29-diani"}, verify_existing=False,
        )
        self.assertEqual(len(targets), 1)
        self.assertEqual(targets[0][0], "story-story-42")
        self.assertEqual(targets[0][3], "2026-12-29-diani")

    @patch.dict(os.environ, {}, clear=True)
    @patch.object(covers, "get_json")
    def test_story_targets_use_rendered_h1_when_database_title_is_placeholder(self, mock_json):
        mock_json.return_value = [{
            "id": "story-42",
            "title": "Headline",
            "category": "Technology",
            "cover_url": "",
        }]
        with tempfile.TemporaryDirectory() as temp_dir:
            stories_dir = Path(temp_dir) / "stories"
            stories_dir.mkdir()
            (stories_dir / "story-42.html").write_text(
                "<html><body><h1>SpaceX Starlink Ukraine update</h1></body></html>",
                encoding="utf-8"
            )
            with patch.object(covers, "SITE_DIR", temp_dir):
                targets = covers.story_targets("https://example.supabase.co", "anon-key")
        self.assertEqual(targets[0][1], "SpaceX Starlink Ukraine update")
        self.assertEqual(targets[0][2], ["SpaceX Starlink Ukraine update"])




class ExistingLiveCoverTests(unittest.TestCase):
    def setUp(self):
        covers.VALID_EXISTING_STORY_COVER_KEYS.clear()

    def tearDown(self):
        covers.VALID_EXISTING_STORY_COVER_KEYS.clear()

    def test_patch_only_accepts_a_verified_live_cover_without_manifest_entry(self):
        covers.VALID_EXISTING_STORY_COVER_KEYS.add("story-existing")
        self.assertTrue(covers.existing_cover_is_available(
            "story-existing", {}, patch_only=True
        ))

    def test_normal_cover_assignment_still_requires_manifest_metadata(self):
        covers.VALID_EXISTING_STORY_COVER_KEYS.add("story-existing")
        self.assertFalse(covers.existing_cover_is_available(
            "story-existing", {}, patch_only=False
        ))

    def test_manifest_cover_remains_available_in_patch_only_mode(self):
        manifest = {"story-existing": {"url": "https://images.example/cover.jpg"}}
        self.assertTrue(covers.existing_cover_is_available(
            "story-existing", manifest, patch_only=True
        ))


class StoryPressTokenRegressionTests(unittest.TestCase):
    def test_pressure_is_not_misclassified_as_press_conference(self):
        central_bank = covers.story_query(
            "Global Central Banks Maintain Monetary Tightening Cycle Amid Persistent Inflation and Energy Market Pressures",
            "Business",
        )
        global_trade = covers.story_query(
            "Global Trade and Supply Chains Face Mounting Pressure From Shifting Tariffs and Geopolitical Disruptions",
            "Business",
        )
        self.assertNotIn("press conference journalists", central_bank)
        self.assertNotIn("press conference journalists", global_trade)
        self.assertIn("central bank building", central_bank)
        self.assertIn("container port", global_trade)

    def test_all_25_unresolved_published_titles_have_subject_specific_queries(self):
        cases = {
            "Big Tech Infrastructure Spending Surges as Industry Weighs Returns on Artificial Intelligence Investments": "AI data center servers",
            "Big Tech Ramps Up AI Capital Spending to $725 Billion Amid Financial Scrutiny": "AI data center servers",
            "Enterprises scale autonomous AI workflows in 2026 amid persistent infrastructure and": "business workflow automation",
            "Publishers Weekly Rounds Up 2026’s Best Books for Children and Teens": "children books bookshelf",
            "African Nations Drive Regulatory Reforms and Manufacturing Investments to Overcome Medicine Import Reliance": "medicine manufacturing",
            "Strained Economics and Falling Referrals Define Publishing in the Age of Artificial Intelligence": "newsroom journalists",
            "Global Central Banks Maintain Monetary Tightening Cycle Amid Persistent Inflation and Energy Market Pressures": "central bank building",
            "Tech Giants Ramp Up Capital Spending on AI Infrastructure Amid Surging Earnings and Growing Funding Gaps": "AI data center servers",
            "U.S. and Global Energy Costs Rise Sharply in 2026 Amid Geopolitical Shocks and Supply Disruptions": "oil refinery",
            "Global Trade and Supply Chains Face Mounting Pressure From Shifting Tariffs and Geopolitical Disruptions": "container port",
            "Software Giants and Enterprises Accelerate Transition Toward Autonomous Workflow Automation": "business workflow automation",
            "Enterprise AI Adoption and ROI Face Growing Pains as Visibility Lags": "business data analytics",
            "Infrastructure Gaps and Regulatory Hurdles Continue to Constrain Cross-Border Trade Across Africa": "African freight train",
            "University of Hawaiʻi at Mānoa Leads $4.7 Million Federal Project to Advance AI Disaster Response": "University Hawaii Manoa campus",
            "Literary Experts Recommend Top Non-Fiction and Biography Works for Readers in 2026": "nonfiction books bookshelf",
            "Haiti’s Electoral Council Bars Two Former Presidents and Slain Leader’s Widow From 2027 Election": "Haiti election",
            "Analyzing the Tricky Word Associations and Solutions for NYT Connections Puzzle Number 1296": "word puzzle tiles",
            "BBC Podcasts Reflect on Tales of Triumph and Joy Featuring Surprise Sisters and Epic Adventures": "podcast recording studio",
            "Understanding the Common Sound System Setup Mistakes That Hurt Your Audio Quality": "home stereo speakers",
            "Uncovering the Purpose of the Four Colored Dots Button on Your Samsung Remote": "Samsung TV remote",
            "Minnesota Golden Gophers Eye Louisiana Tech Quarterback Blake Baker in Transfer Portal": "college football quarterback",
            "Trump Labels Federal Reserve America's Most Dangerous Enemy in Fresh Call for Lower Interest Rates": "Federal Reserve building",
            "Food Industry Fueling Global Obesity Crisis, Warns UK Pediatric Expert": "ultra processed food",
            "New Basquiat Exhibition in Miami Illuminates Hidden Imagery in His Paintings": "Jean Michel Basquiat exhibition",
            "Wordle #2018 Unveils Winter Weather Solution With Sneaky Double Letter Challenge": "word puzzle tiles",
            "Singapore Charges Former Nvidia Customer Megaspeed Over $162 Million in Alleged Criminal Proceeds": "Nvidia AI chips",
            "Mumbai-Based Saraswat Bank Suspends Digital Services Following Recent Cybersecurity Incident": "Saraswat Bank India",
            "South African Spinners Aim to Take Controlled Chaos Motorsport to New Heights": "South African spinning motorsport",
        }
        for title, expected in cases.items():
            with self.subTest(title=title):
                queries = covers.story_query(title, "News")
                self.assertTrue(queries)
                self.assertEqual(queries[0], expected)

    def test_placeholder_headline_cover_is_refreshed_after_real_title_exists(self):
        entry = {
            "url": "https://images.unsplash.com/photo-placeholder",
            "provider": "Unsplash",
            "title": "Headline",
        }
        self.assertTrue(covers.cover_needs_refresh(
            "story-placeholder", {"story-placeholder": entry}, "/tmp/covers"
        ))


class StoryCoverMetadataTests(unittest.TestCase):
    def test_manifest_attribution_is_written_to_story_metadata(self):
        entry = {
            "alt": "Illustrative photograph of a coastal park.",
            "creator": "Example Photographer",
            "creator_url": "https://commons.wikimedia.org/wiki/User:Example",
            "license": "CC BY-SA 4.0",
            "license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
            "landing": "https://commons.wikimedia.org/wiki/File:Example.jpg",
            "provider": "Wikimedia Commons",
            "attribution": "Cropped/resized by IronTeal.",
        }
        self.assertEqual(
            covers.story_cover_metadata(entry),
            {
                "cover_alt_text": entry["alt"],
                "cover_creator": entry["creator"],
                "cover_creator_url": entry["creator_url"],
                "cover_license": entry["license"],
                "cover_license_url": entry["license_url"],
                "cover_source_url": entry["landing"],
                "cover_provider": entry["provider"],
                "cover_attribution": entry["attribution"],
            },
        )

    def test_missing_optional_metadata_is_not_written_as_empty_strings(self):
        self.assertEqual(
            covers.story_cover_metadata({"creator": "Photographer", "license": "Public domain"}),
            {"cover_creator": "Photographer", "cover_license": "Public domain"},
        )



class FullFrameCoverRenderingTests(unittest.TestCase):
    def test_cover_pipeline_resizes_without_center_cropping(self):
        import inspect
        source = inspect.getsource(covers.save_cover)
        self.assertNotIn("img.crop(", source)
        self.assertIn("img.thumbnail((1600, 1200))", source)

    def test_story_cover_styles_show_the_full_image(self):
        css = (Path(__file__).resolve().parents[1] / "style.css").read_text(encoding="utf-8")
        self.assertIn(".item-cover,", css)
        self.assertIn("object-fit: contain !important;", css)


class CommonsCoverFallbackTests(unittest.TestCase):
    def test_all_unlocalized_audit_keys_have_curated_commons_queries(self):
        path = Path(__file__).resolve().parents[1] / "scripts" / "localize-cover-assets.py"
        spec = importlib.util.spec_from_file_location("localize_cover_assets_test", path)
        module = importlib.util.module_from_spec(spec)
        # Import only the pure metadata/search logic; Pillow is installed by
        # the cover-localization workflow, not required by this offline test.
        pillow_stub = types.ModuleType("PIL")
        pillow_stub.Image = object()
        pillow_stub.ImageOps = object()
        pillow_stub.UnidentifiedImageError = type("UnidentifiedImageError", (Exception,), {})
        with patch.dict(sys.modules, {"PIL": pillow_stub}):
            spec.loader.exec_module(module)
        expected = {
            "story-d07e6615-f433-4825-8a83-4985795245eb",
            "story-23684dd8-5827-4301-879a-71931de18f72",
            "story-89fea63c-531d-46b0-b22d-04afe6990fa3",
            "story-9df800ce-aa04-4178-9af1-074eac1ac989",
            "story-aa5c874c-2303-4008-9da6-56b6f5777c46",
            "story-1ed52e76-3556-451e-b56b-300d84752cbe",
            "story-0375e180-5e8f-4965-af7b-876dcbc40e38",
            "story-d4fbb8a3-2713-4eaa-87f2-aca3e9c61fa9",
            "story-f124e28d-109a-4d1e-9f65-cc3f68190029",
            "story-af219b63-1256-48db-8067-999e55cd7bae",
            "story-7a38178c-68e9-43d2-b7f1-fe98fa5c9ffc",
            "story-39090e52-2612-4afb-b045-26c597b93685",
            "story-2cfdf3b8-155e-4c7f-99ca-ebbae5f05b2d",
            "story-44acbdc5-3077-4eb5-b1e2-77b196cc277f",
            "story-548e87e0-366c-4811-85ac-e4bb6512365e",
            "story-cb6a81e6-50c4-49e5-8b57-647639e171f9",
            "story-839140bc-504b-433d-930b-66a08b1e249c",
            "story-9893b796-1aaf-4713-bf5f-e7eae1536142",
            "story-0e5d6bb6-d5a5-4a4f-8d3a-5674d2f408f3",
            "story-924cbfa4-dd4a-4f38-850a-6292df75014a",
            "story-b3498b19-53f0-4d94-9912-6c507a025f92",
        }
        self.assertEqual(expected, set(module.STORY_COMMONS_QUERIES))
        self.assertEqual(expected, set(module.STORY_TITLES))
        request = path.parents[1] / "ops" / "cover-repair-request-2027-01-02.txt"
        requested = next(line.split("=", 1)[1] for line in request.read_text(encoding="utf-8").splitlines() if line.startswith("story_keys=")).split(",")
        self.assertEqual(expected, set(requested))

    def test_commons_search_extracts_creator_license_and_source(self):
        path = Path(__file__).resolve().parents[1] / "scripts" / "localize-cover-assets.py"
        spec = importlib.util.spec_from_file_location("localize_cover_assets_test", path)
        module = importlib.util.module_from_spec(spec)
        # Import only the pure metadata/search logic; Pillow is installed by
        # the cover-localization workflow, not required by this offline test.
        pillow_stub = types.ModuleType("PIL")
        pillow_stub.Image = object()
        pillow_stub.ImageOps = object()
        pillow_stub.UnidentifiedImageError = type("UnidentifiedImageError", (Exception,), {})
        with patch.dict(sys.modules, {"PIL": pillow_stub}):
            spec.loader.exec_module(module)
        payload = {
            "query": {"pages": {"1": {
                "index": 1, "title": "File:Example medical research.jpg",
                "imageinfo": [{
                    "url": "https://upload.wikimedia.org/example.jpg",
                    "thumburl": "https://upload.wikimedia.org/example-1600px.jpg",
                    "width": 1600, "height": 1000,
                    "extmetadata": {
                        "LicenseShortName": {"value": "CC BY 4.0"},
                        "LicenseUrl": {"value": "https://creativecommons.org/licenses/by/4.0/"},
                        "Artist": {"value": "Example Photographer"},
                        "ImageDescription": {"value": "Medical research laboratory"},
                    },
                }],
            }}},
        }
        class Response:
            def __enter__(self):
                return self
            def __exit__(self, *_args):
                return False
            def read(self):
                return __import__("json").dumps(payload).encode("utf-8")
        with patch.object(module.urllib.request, "urlopen", return_value=Response()):
            entry = module.commons_search_entry("medical research laboratory", "Medical research")
        self.assertEqual(entry["creator"], "Example Photographer")
        self.assertEqual(entry["license"], "CC BY 4.0")
        self.assertEqual(entry["landing"], "https://commons.wikimedia.org/wiki/File:Example_medical_research.jpg")
        self.assertTrue(entry["url"].endswith("example-1600px.jpg"))


    def test_openverse_fallback_requires_creator_license_and_dimensions(self):
        path = Path(__file__).resolve().parents[1] / "scripts" / "localize-cover-assets.py"
        spec = importlib.util.spec_from_file_location("localize_cover_assets_test", path)
        module = importlib.util.module_from_spec(spec)
        pillow_stub = types.ModuleType("PIL")
        pillow_stub.Image = object()
        pillow_stub.ImageOps = object()
        pillow_stub.UnidentifiedImageError = type("UnidentifiedImageError", (Exception,), {})
        payload = {"results": [{
            "url": "https://images.example.org/original.jpg",
            "thumbnail": "https://images.example.org/thumb.jpg",
            "creator": "Example Photographer", "license": "by",
            "license_version": "4.0",
            "license_url": "https://creativecommons.org/licenses/by/4.0/",
            "foreign_landing_url": "https://openverse.org/image/example",
            "source": "Example Archive", "title": "Solar panels at a power station",
            "width": 1600, "height": 900,
        }]}
        class Response:
            def __enter__(self):
                return self
            def __exit__(self, *_args):
                return False
            def read(self):
                return __import__("json").dumps(payload).encode("utf-8")
        with patch.dict(sys.modules, {"PIL": pillow_stub}):
            spec.loader.exec_module(module)
        with patch.object(module.urllib.request, "urlopen", return_value=Response()):
            entry = module.openverse_search_entry("solar energy power station", "Solar energy")
        self.assertEqual(entry["creator"], "Example Photographer")
        self.assertEqual(entry["license"], "BY 4.0")
        self.assertEqual(entry["url"], "https://images.example.org/thumb.jpg")
        self.assertEqual(entry["landing"], "https://openverse.org/image/example")
