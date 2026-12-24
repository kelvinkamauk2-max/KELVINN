import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check-cover-assets.py"
SPEC = importlib.util.spec_from_file_location("check_cover_assets", SCRIPT)
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


class CoverManifestTests(unittest.TestCase):
    def test_loads_unique_safe_cover_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            manifest = Path(tmp) / "covers.json"
            manifest.write_text(json.dumps({
                "story-a": {"file": "covers/a.jpg"},
                "story-b": {"file": "covers/a.jpg"},
                "story-c": {"file": "covers/b.webp"},
            }), encoding="utf-8")
            self.assertEqual(module.load_cover_paths(manifest), ["covers/a.jpg", "covers/b.webp"])

    def test_rejects_path_traversal(self):
        with tempfile.TemporaryDirectory() as tmp:
            manifest = Path(tmp) / "covers.json"
            manifest.write_text(json.dumps({"story": {"file": "covers/../secret.jpg"}}), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Unsafe"):
                module.load_cover_paths(manifest)

    def test_rejects_paths_outside_covers_directory(self):
        with tempfile.TemporaryDirectory() as tmp:
            manifest = Path(tmp) / "covers.json"
            manifest.write_text(json.dumps({"story": {"file": "thumbs/a.png"}}), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Unsafe"):
                module.load_cover_paths(manifest)


class LiveAssetTests(unittest.TestCase):
    def test_successful_range_request_returns_status(self):
        class Response:
            status = 206
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def read(self, size): return b"x"
        with mock.patch.object(module, "urlopen", return_value=Response()) as opener:
            self.assertEqual(module.check_live_asset("https://example.test/covers/a.jpg"), 206)
            request = opener.call_args.args[0]
            self.assertEqual(request.get_header("Range"), "bytes=0-0")

    def test_http_error_is_reported(self):
        error = HTTPError("https://example.test/covers/a.jpg", 404, "Not Found", {}, None)
        with mock.patch.object(module, "urlopen", side_effect=error):
            with self.assertRaisesRegex(RuntimeError, "HTTP 404"):
                module.check_live_asset("https://example.test/covers/a.jpg")


if __name__ == "__main__":
    unittest.main()
