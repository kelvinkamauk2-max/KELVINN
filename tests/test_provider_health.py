import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

MODULE = Path(__file__).resolve().parents[1] / "research-kit" / "provider_health.py"
spec = importlib.util.spec_from_file_location("provider_health", MODULE)
health = importlib.util.module_from_spec(spec)
spec.loader.exec_module(health)


class ProviderHealthTests(unittest.TestCase):
    def test_records_only_allowlisted_quota_headers_and_never_credentials(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = str(Path(tmp) / "events.jsonl")
            old = os.environ.get("IRONTEAL_PROVIDER_TELEMETRY_FILE")
            os.environ["IRONTEAL_PROVIDER_TELEMETRY_FILE"] = path
            try:
                health.record_event(
                    "Pexels", "https://api.pexels.com/v1/search?query=private",
                    200, {"X-Ratelimit-Remaining": "123", "Authorization": "secret"},
                    17, None
                )
                event = json.loads(Path(path).read_text(encoding="utf-8").strip())
                self.assertEqual(event["provider"], "Pexels")
                self.assertEqual(event["quota_headers"]["x-ratelimit-remaining"], "123")
                self.assertNotIn("authorization", json.dumps(event).lower())
                self.assertNotIn("private", json.dumps(event))
                self.assertNotIn("secret", json.dumps(event))
            finally:
                if old is None:
                    os.environ.pop("IRONTEAL_PROVIDER_TELEMETRY_FILE", None)
                else:
                    os.environ["IRONTEAL_PROVIDER_TELEMETRY_FILE"] = old

    def test_disabled_telemetry_creates_no_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.environ.pop("IRONTEAL_PROVIDER_TELEMETRY_FILE", None)
            health.record_event("Pexels", "https://api.pexels.com", 200)
            self.assertEqual(list(Path(tmp).iterdir()), [])

    def test_summary_marks_rate_limit_and_quota_visibility(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "events.jsonl"
            path.write_text(
                json.dumps({"provider":"Unsplash","status":429,"quota_headers":{"retry-after":"60"}})+"\\n",
                encoding="utf-8"
            )
            rows = __import__("runpy").run_path(
                str(Path(__file__).resolve().parents[1] / "scripts" / "summarize-provider-health.py")
            )
            result = rows["summarize"](str(path))[0]
            self.assertIn("RATE LIMITED", result["state"])
            self.assertEqual(result["quota"]["retry-after"], "60")


if __name__ == "__main__":
    unittest.main()
