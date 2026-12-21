#!/usr/bin/env python3
"""Publish approved stories whose scheduled time has passed.

Uses the Supabase service key so it can publish without a signed-in editor.
Run by .github/workflows/scheduled.yml every 15 minutes; safe to re-run.

Environment:
  SUPABASE_SERVICE_KEY   service_role key (GitHub secret; never in a file)
"""

import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent


def read_project_url():
    try:
        text = (BASE / "supabase-config.js").read_text(encoding="utf-8")
    except OSError:
        return ""
    match = re.search(r'SUPABASE_URL\s*=\s*"([^"]+)"', text)
    return match.group(1).rstrip("/") if match else ""


def call(url, key, method="GET", payload=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"apikey": key}
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = "Bearer " + key
    request = urllib.request.Request(url, data=data, method=method, headers={
        **headers,
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    })
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.status, response.read()


def main():
    key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    url = read_project_url()
    if not (key and url):
        print("publish-scheduled: SUPABASE_SERVICE_KEY not set; nothing published")
        return 0

    now = datetime.now(timezone.utc).isoformat()
    due_url = (f"{url}/rest/v1/stories?select=id,title&status=eq.approved"
               f"&scheduled_at=lte.{urllib.parse.quote(now)}&limit=100")
    try:
        _, raw = call(due_url, key)
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        if "scheduled_at" in detail or "column" in detail:
            print("publish-scheduled: run supabase/migration-10-scheduling-social.sql first")
            return 0
        print("publish-scheduled: could not load due stories:", detail)
        return 1

    due = json.loads(raw.decode("utf-8") or "[]")
    if not due:
        print("publish-scheduled: nothing due")
        return 0

    published = 0
    for story in due:
        try:
            call(f"{url}/rest/v1/stories?id=eq.{story['id']}", key, "PATCH",
                 {"status": "published"})
            published += 1
        except urllib.error.HTTPError as exc:
            print(f"publish-scheduled: failed for {story['id']}: {exc.read().decode('utf-8', 'replace')[:200]}")

    print(f"publish-scheduled: {published} of {len(due)} due stories published")
    return 0


if __name__ == "__main__":
    sys.exit(main())
