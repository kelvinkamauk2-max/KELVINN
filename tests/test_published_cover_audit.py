import importlib.util
import unittest
from pathlib import Path
from unittest import mock
from urllib.error import HTTPError

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "audit-published-covers.py"
SPEC = importlib.util.spec_from_file_location("audit_published_covers", SCRIPT)
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


class CoverUrlTests(unittest.TestCase):
    def test_blank_cover_is_reported_missing(self):
        rows = [{"id": "1", "title": "No cover", "status": "published", "cover_url": ""}]
        result = module.audit(rows, "https://ironteal.pages.dev")
        self.assertEqual(result[0]["result"], "missing")

    def test_relative_cover_url_resolves_to_site(self):
        self.assertEqual(
            module.resolve_cover_url("/covers/a.jpg", "https://ironteal.pages.dev"),
            "https://ironteal.pages.dev/covers/a.jpg",
        )

    def test_non_https_cover_is_rejected(self):
        status, detail = module.check_image("http://example.test/a.jpg")
        self.assertEqual(status, "invalid_url")
        self.assertIn("HTTPS", detail)


class LiveImageTests(unittest.TestCase):
    def test_successful_image_response(self):
        class Headers:
            def get(self, name, default=""):
                return "image/jpeg" if name == "Content-Type" else default
        class Response:
            status = 206
            headers = Headers()
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def read(self, size): return b"\xff\xd8\xff"
        with mock.patch.object(module, "urlopen", return_value=Response()):
            self.assertEqual(module.check_image("https://example.test/a.jpg")[0], "ok")

    def test_html_response_is_not_accepted_as_an_image(self):
        class Headers:
            def get(self, name, default=""):
                return "text/html" if name == "Content-Type" else default
        class Response:
            status = 200
            headers = Headers()
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def read(self, size): return b"<html>"
        with mock.patch.object(module, "urlopen", return_value=Response()):
            self.assertEqual(module.check_image("https://example.test/a.jpg")[0], "not_image")

    def test_http_404_is_reported(self):
        error = HTTPError("https://example.test/a.jpg", 404, "Not Found", {}, None)
        with mock.patch.object(module, "urlopen", side_effect=error):
            self.assertEqual(module.check_image("https://example.test/a.jpg")[0], "http_error")


if __name__ == "__main__":
    unittest.main()
