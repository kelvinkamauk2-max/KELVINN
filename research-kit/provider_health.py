#!/usr/bin/env python3
"""Privacy-safe, passive telemetry for external provider API calls.

Writes only when IRONTEAL_PROVIDER_TELEMETRY_FILE is configured. Never records
request bodies, query strings, credentials, response bodies, or user content.
"""
import json
import os
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit

QUOTA_HEADERS = {
    "ratelimit-limit", "ratelimit-remaining", "ratelimit-reset",
    "x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset",
    "x-ratelimit-limit-requests", "x-ratelimit-remaining-requests",
    "x-ratelimit-reset-requests", "x-ratelimit-limit-tokens",
    "x-ratelimit-remaining-tokens", "x-ratelimit-reset-tokens",
    "x-requests-limit", "x-requests-remaining", "retry-after",
}


def record_event(provider, endpoint, status=None, headers=None, elapsed_ms=0, error=None):
    """Append one sanitized event. Monitoring must never break the publishing run."""
    path = os.environ.get("IRONTEAL_PROVIDER_TELEMETRY_FILE", "").strip()
    if not path:
        return
    safe_headers = {}
    try:
        items = headers.items() if headers else ()
        for key, value in items:
            name = str(key).lower()
            if name in QUOTA_HEADERS and value is not None:
                safe_headers[name] = str(value)[:80]
        host = urlsplit(str(endpoint or "")).hostname or "unknown"
        event = {
            "at": datetime.now(timezone.utc).isoformat(),
            "provider": str(provider)[:50],
            "host": host[:120],
            "status": int(status) if status is not None else None,
            "elapsed_ms": max(0, int(elapsed_ms or 0)),
            "quota_headers": safe_headers,
            "error": str(error)[:60] if error else None,
        }
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        with open(path, "a", encoding="utf-8") as stream:
            stream.write(json.dumps(event, sort_keys=True) + "\\n")
    except Exception:
        # Telemetry is strictly best-effort and cannot affect newsroom work.
        return
