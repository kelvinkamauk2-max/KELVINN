from __future__ import annotations

import unittest

from fastapi.testclient import TestClient

from intelligence.app.main import app


class RequestGuardTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_declared_request_body_over_64_kb_is_rejected(self):
        response = self.client.post(
            "/v1/evidence/compare",
            content=b"x" * (64 * 1024 + 1),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(response.status_code, 413)

    def test_api_responses_are_not_cached(self):
        response = self.client.get("/v1/capabilities")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers.get("cache-control"), "no-store")


if __name__ == "__main__":
    unittest.main()
