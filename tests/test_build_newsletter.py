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


if __name__ == "__main__":
    unittest.main()
