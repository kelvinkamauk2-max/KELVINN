"""Fail-closed Supabase session validation and editor/admin authorization."""
from __future__ import annotations

import os
from dataclasses import dataclass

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

    return StaffPrincipal(user_id=user_id, email=user.get("email"), role=profile["role"])
