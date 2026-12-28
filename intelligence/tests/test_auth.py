from __future__ import annotations

import asyncio
import base64
import json
import os
import unittest
from unittest.mock import patch

import httpx
from fastapi import HTTPException

from intelligence.app.auth import (
    StaffPrincipal,
    _RATE_BUCKETS,
    check_research_rate_limit,
    enforce_editor_mfa_if_enrolled,
    require_editor,
)


class FakeAsyncClient:
    profile = {"id": "editor-1", "role": "editor", "account_status": "approved"}
    auth_status = 200
    user_factors = []

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def get(self, url, **kwargs):
        request = httpx.Request("GET", url)
        if url.endswith("/auth/v1/user"):
            return httpx.Response(
                self.auth_status,
                json={"id": "editor-1", "email": "editor@example.org", "factors": self.user_factors} if self.auth_status == 200 else {"message": "invalid"},
                request=request,
            )
        return httpx.Response(200, json=[self.profile], request=request)


class EditorAuthorizationTests(unittest.TestCase):
    def setUp(self):
        _RATE_BUCKETS.clear()
        FakeAsyncClient.profile = {"id": "editor-1", "role": "editor", "account_status": "approved"}
        FakeAsyncClient.auth_status = 200
        FakeAsyncClient.user_factors = []
        self.env = patch.dict(os.environ, {
            "SUPABASE_URL": "https://project.example",
            "SUPABASE_ANON_KEY": "public-test-key",
        }, clear=True)
        self.env.start()
        self.client_patch = patch("intelligence.app.auth.httpx.AsyncClient", FakeAsyncClient)
        self.client_patch.start()

    def tearDown(self):
        self.client_patch.stop()
        self.env.stop()


    @staticmethod
    def _token(aal):
        payload = base64.urlsafe_b64encode(json.dumps({
            "sub": "editor-1", "aal": aal
        }).encode()).decode().rstrip("=")
        return "header." + payload + ".signature"

    def test_editor_with_verified_factor_requires_aal2(self):
        FakeAsyncClient.user_factors = [{"status": "verified"}]
        with self.assertRaises(HTTPException) as caught:
            asyncio.run(require_editor("Bearer " + self._token("aal1")))
        self.assertEqual(caught.exception.status_code, 403)

    def test_editor_with_verified_factor_allows_aal2(self):
        FakeAsyncClient.user_factors = [{"status": "verified"}]
        principal = asyncio.run(require_editor("Bearer " + self._token("aal2")))
        self.assertEqual(principal.role, "editor")

    def test_admin_is_not_blocked_by_editor_mfa_gate(self):
        FakeAsyncClient.profile = {"id": "editor-1", "role": "admin", "account_status": "approved"}
        FakeAsyncClient.user_factors = [{"status": "verified"}]
        principal = asyncio.run(require_editor("Bearer " + self._token("aal1")))
        self.assertEqual(principal.role, "admin")

    def test_approved_editor_is_allowed(self):
        principal = asyncio.run(require_editor("Bearer valid-token"))
        self.assertEqual(principal.role, "editor")
        self.assertEqual(principal.user_id, "editor-1")

    def test_approved_admin_is_allowed(self):
        FakeAsyncClient.profile = {"id": "editor-1", "role": "admin", "account_status": "approved"}
        principal = asyncio.run(require_editor("Bearer valid-token"))
        self.assertEqual(principal.role, "admin")

    def test_journalist_is_denied(self):
        FakeAsyncClient.profile = {"id": "editor-1", "role": "journalist", "account_status": "approved"}
        with self.assertRaises(HTTPException) as caught:
            asyncio.run(require_editor("Bearer valid-token"))
        self.assertEqual(caught.exception.status_code, 403)

    def test_unapproved_editor_is_denied(self):
        FakeAsyncClient.profile = {"id": "editor-1", "role": "editor", "account_status": "pending"}
        with self.assertRaises(HTTPException) as caught:
            asyncio.run(require_editor("Bearer valid-token"))
        self.assertEqual(caught.exception.status_code, 403)

    def test_invalid_session_is_denied(self):
        FakeAsyncClient.auth_status = 401
        with self.assertRaises(HTTPException) as caught:
            asyncio.run(require_editor("Bearer invalid-token"))
        self.assertEqual(caught.exception.status_code, 401)

    def test_missing_bearer_is_denied(self):
        with self.assertRaises(HTTPException) as caught:
            asyncio.run(require_editor(None))
        self.assertEqual(caught.exception.status_code, 401)

    def test_research_rate_limit_allows_30_requests_per_minute(self):
        principal = StaffPrincipal("editor-1", "editor@example.org", "editor")
        for index in range(30):
            check_research_rate_limit(principal, now=100.0 + index / 100)
        with self.assertRaises(HTTPException) as caught:
            check_research_rate_limit(principal, now=101.0)
        self.assertEqual(caught.exception.status_code, 429)
        self.assertIn("Retry-After", caught.exception.headers)

    def test_research_rate_limit_resets_after_window(self):
        principal = StaffPrincipal("editor-1", "editor@example.org", "editor")
        for index in range(30):
            check_research_rate_limit(principal, now=100.0)
        check_research_rate_limit(principal, now=160.1)

    def test_missing_supabase_configuration_fails_closed(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(HTTPException) as caught:
                asyncio.run(require_editor("Bearer valid-token"))
        self.assertEqual(caught.exception.status_code, 503)


if __name__ == "__main__":
    unittest.main()
