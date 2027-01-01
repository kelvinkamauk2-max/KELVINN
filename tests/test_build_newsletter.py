import importlib.util
import os
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "build-newsletter.py"
SPEC = importlib.util.spec_from_file_location("build_newsletter", SCRIPT)
build_newsletter = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(build_newsletter)


class NewsletterBriefTimeoutTests(unittest.TestCase):
    def test_optional_ai_brief_uses_bounded_single_attempt(self):
        captured = {}

        class FakeOpenAI:
            def __init__(self, **kwargs):
                captured.update(kwargs)
                self.chat = SimpleNamespace(
                    completions=SimpleNamespace(
                        create=lambda **request: SimpleNamespace(
                            choices=[SimpleNamespace(
                                message=SimpleNamespace(content="A concise, factual brief.")
                            )]
                        )
                    )
                )

        fake_module = SimpleNamespace(OpenAI=FakeOpenAI)
        with patch.dict(os.environ, {
            "OPENAI_API_KEY": "test-only-key",
            "OPENAI_BASE_URL": "https://provider.invalid/v1",
            "OPENAI_MODEL": "test-model",
        }), patch.dict(sys.modules, {"openai": fake_module}):
            result = build_newsletter.openai_intro(
                [{"headline": "A verified headline", "outlet": "Example", "category": "World"}],
                [],
            )

        self.assertEqual(result, "A concise, factual brief.")
        self.assertEqual(captured["timeout"], 20.0)
        self.assertEqual(captured["max_retries"], 0)
        self.assertEqual(captured["base_url"], "https://provider.invalid/v1")

    def test_unavailable_optional_provider_returns_to_fallback(self):
        class FailingOpenAI:
            def __init__(self, **kwargs):
                self.chat = SimpleNamespace(
                    completions=SimpleNamespace(
                        create=lambda **request: (_ for _ in ()).throw(TimeoutError("simulated timeout"))
                    )
                )

        with patch.dict(os.environ, {"OPENAI_API_KEY": "test-only-key"}), patch.dict(
            sys.modules, {"openai": SimpleNamespace(OpenAI=FailingOpenAI)}
        ):
            result = build_newsletter.openai_intro(
                [{"headline": "A verified headline", "outlet": "Example", "category": "World"}],
                [],
            )

        self.assertIsNone(result)
        fallback = build_newsletter.fallback_intro(
            [{"headline": "A verified headline", "category": "World"}],
            [],
        )
        self.assertIn("World", fallback)
        self.assertTrue(fallback.startswith("Today's edition:"))


class NewsletterCoverTests(unittest.TestCase):
    def test_local_manifest_cover_is_preferred_to_external_database_url(self):
        import json
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp)
            (site / "covers").mkdir()
            (site / "covers" / "story-test.jpg").write_bytes(b"image")
            manifest = {"story-test": {"file": "covers/story-test.jpg", "alt": "A matching editorial photograph"}}
            (site / "covers.json").write_text(json.dumps(manifest), encoding="utf-8")
            url, alt, entry = build_newsletter.story_cover(
                site,
                {"id": "test", "title": "A story", "cover_url": "https://remote.invalid/old.jpg"},
                manifest,
            )
            self.assertEqual(url, build_newsletter.BASE_URL + "/covers/story-test.jpg")
            self.assertEqual(alt, "A matching editorial photograph")
            self.assertEqual(entry["file"], "covers/story-test.jpg")

    def test_story_keyed_manifest_url_is_used_without_database_cover_url(self):
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            manifest = {
                "story-abc": {
                    "url": "https://images.example.test/editorial-cover.jpg",
                    "alt": "A verified editorial image",
                    "creator": "Example Photographer",
                    "license": "CC BY 4.0",
                }
            }
            url, alt, entry = build_newsletter.story_cover(
                Path(tmp), {"id": "abc", "title": "A story", "cover_url": ""}, manifest
            )
            self.assertEqual(url, manifest["story-abc"]["url"])
            self.assertEqual(alt, "A verified editorial image")
            self.assertEqual(entry["creator"], "Example Photographer")

    def test_story_without_a_verified_cover_uses_the_branded_newsroom_fallback(self):
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            url, alt, entry = build_newsletter.story_cover(Path(tmp), {"id": "missing", "title": "A story"}, {})
            self.assertEqual(url, build_newsletter.BASE_URL + "/og/newsroom-card.png")
            self.assertEqual(alt, "IronTeal newsroom cover")


if __name__ == "__main__":
    unittest.main()
