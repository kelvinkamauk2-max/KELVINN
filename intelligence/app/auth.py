"""Fail-closed Supabase session validation and editor/admin authorization."""
from __future__ import annotations

import base64
import json
import os
from collections import deque
from dataclasses import dataclass
from time import monotonic

import httpx
from fastapi import Header, HTTPException


@dataclass(frozen=True)
class StaffPrincipal:
    user_id: str
    email: str | None
    role: str


def _settings() -> tuple[str, str]:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    anon = os.getenv("SUPABASE_ANON_KEY", "").strip()
    if not url or not anon:
        raise HTTPException(status_code=503, detail="Staff authentication is not configured.")
    return url, anon


def _validated_token_claims(token: str, expected_user_id: str) -> dict[str, object]:
    """Decode claims only after Supabase Auth has accepted the bearer token."""
    try:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("not a JWT")
        payload = parts[1] + "=" * (-len(parts[1]) % 4)
        claims = json.loads(base64.urlsafe_b64decode(payload.encode("ascii")))
    except (ValueError, TypeError, json.JSONDecodeError, UnicodeError):
        raise HTTPException(status_code=401, detail="The newsroom session claims are invalid.")
    if not isinstance(claims, dict) or claims.get("sub") != expected_user_id:
        raise HTTPException(status_code=401, detail="The newsroom session identity does not match.")
    return claims


def enforce_editor_mfa_if_enrolled(
    role: str,
    factors: object,
    token: str,
    user_id: str,
) -> None:
    """Mirror the existing page gate: editors with verified factors need AAL2."""
    if role != "editor" or not isinstance(factors, list):
        return
    verified = [factor for factor in factors if isinstance(factor, dict) and factor.get("status") == "verified"]
    if not verified:
        return
    claims = _validated_token_claims(token, user_id)
    if claims.get("aal") != "aal2":
        raise HTTPException(
            status_code=403,
            detail="Complete multi-factor authentication before using Research Copilot.",
        )


async def require_editor(authorization: str | None = Header(default=None)) -> StaffPrincipal:
    """Validate the bearer token with Supabase Auth and enforce the DB-backed role."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="A signed-in newsroom session is required.")
    token = authorization[7:].strip()
    if not token or len(token) > 8192:
        raise HTTPException(status_code=401, detail="Invalid newsroom session.")

    base_url, anon_key = _settings()
    headers = {"apikey": anon_key, "Authorization": f"Bearer {token}"}
    timeout = httpx.Timeout(6.0, connect=3.0)

    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            user_response = await client.get(f"{base_url}/auth/v1/user", headers=headers)
            if user_response.status_code in (401, 403):
                raise HTTPException(status_code=401, detail="Your newsroom session is invalid or expired.")
            if user_response.status_code != 200:
                raise HTTPException(status_code=503, detail="Could not validate the newsroom session.")
            user = user_response.json()
            user_id = user.get("id")
            if not isinstance(user_id, str) or not user_id:
                raise HTTPException(status_code=401, detail="The newsroom session has no valid user.")

            profile_response = await client.get(
                f"{base_url}/rest/v1/profiles",
                params={"id": f"eq.{user_id}", "select": "id,role,account_status"},
                headers=headers,
            )
            if profile_response.status_code != 200:
                raise HTTPException(status_code=503, detail="Could not verify newsroom permissions.")
            profiles = profile_response.json()
    except HTTPException:
        raise
    except (httpx.HTTPError, ValueError):
        raise HTTPException(status_code=503, detail="The newsroom identity service is temporarily unavailable.")

    profile = profiles[0] if isinstance(profiles, list) and profiles else None
    if not profile or profile.get("id") != user_id:
        raise HTTPException(status_code=403, detail="No approved newsroom profile was found.")
    if profile.get("role") not in {"editor", "admin"}:
        raise HTTPException(status_code=403, detail="The Research Copilot is restricted to editors and admins.")
    if profile.get("account_status") != "approved":
        raise HTTPException(status_code=403, detail="Your newsroom account is not approved.")

    enforce_editor_mfa_if_enrolled(profile["role"], user.get("factors"), token, user_id)
    return StaffPrincipal(user_id=user_id, email=user.get("email"), role=profile["role"])


_RATE_WINDOW_SECONDS = 60.0
_RATE_MAX_REQUESTS = 30
_RATE_BUCKETS: dict[str, deque[float]] = {}


def check_research_rate_limit(staff: StaffPrincipal, now: float | None = None) -> None:
    """Apply a bounded per-editor sliding-window limit to research operations."""
    current = monotonic() if now is None else now
    bucket = _RATE_BUCKETS.setdefault(staff.user_id, deque())
    while bucket and current - bucket[0] >= _RATE_WINDOW_SECONDS:
        bucket.popleft()
    if len(bucket) >= _RATE_MAX_REQUESTS:
        retry_after = max(1, int(_RATE_WINDOW_SECONDS - (current - bucket[0])) + 1)
        raise HTTPException(
            status_code=429,
            detail="Research request limit reached. Please wait before searching again.",
            headers={"Retry-After": str(retry_after)},
        )
    bucket.append(current)

    # Bound memory if staff accounts are added or removed over time.
    if len(_RATE_BUCKETS) > 500:
        stale = [
            user_id for user_id, requests in _RATE_BUCKETS.items()
            if not requests or current - requests[-1] >= _RATE_WINDOW_SECONDS
        ]
        for user_id in stale:
            _RATE_BUCKETS.pop(user_id, None)


async def require_research_access(
    authorization: str | None = Header(default=None),
) -> StaffPrincipal:
    """Authenticate staff and apply the per-user research rate limit."""
    staff = await require_editor(authorization)
    check_research_rate_limit(staff)
    return staff
