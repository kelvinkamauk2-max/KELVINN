#!/usr/bin/env python3
"""Publish editor-approved stories whose scheduled time has passed.

This is deliberately not an AI approval path: only stories already marked
"approved" by an editor are eligible. The workflow runs every 15 minutes.
Each update stamps published_at and is read back from Supabase before success
is reported. Missing credentials, schema errors, and failed confirmations fail
the job instead of silently appearing healthy.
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
        "Prefer": "return=representation",
    })
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.status, response.read()


def main():
    key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    url = read_project_url()
    if not key:
        print("::error title=Missing Supabase credential::SUPABASE_SERVICE_KEY is not set.")
        return 1
    if not url:
        print("::error title=Missing Supabase URL::SUPABASE_URL was not found in supabase-config.js.")
        return 1

    targets_path = os.environ.get("SCHEDULED_COVER_TARGETS_FILE", "").strip()
    if targets_path:
        target_file = Path(targets_path)
        target_file.parent.mkdir(parents=True, exist_ok=True)
        target_file.write_text("", encoding="utf-8")

    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    due_url = (
        f"{url}/rest/v1/stories?select=id,title&status=eq.approved"
        f"&scheduled_at=lte.{urllib.parse.quote(now)}&limit=100"
    )
    try:
        _, raw = call(due_url, key)
        due = json.loads(raw.decode("utf-8") or "[]")
        if not isinstance(due, list):
            raise ValueError("Supabase returned an unexpected due-stories response.")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        if "scheduled_at" in detail or "column" in detail:
            print("::error title=Scheduling schema unavailable::Apply supabase/migration-10-scheduling-social.sql before enabling scheduled publishing.")
        else:
            print("::error title=Could not load approved stories::" + detail)
        return 1
    except (urllib.error.URLError, ValueError, json.JSONDecodeError) as exc:
        print("::error title=Could not load approved stories::" + str(exc))
        return 1

    if not due:
        print("publish-scheduled: no editor-approved stories are due")
        return 0

    published = 0
    failures = []
    for story in due:
        story_id = str(story.get("id") or "").strip()
        if not story_id:
            failures.append("A due story was returned without an id.")
            continue

        story_filter = urllib.parse.quote(story_id, safe="")
        patch_url = (
            f"{url}/rest/v1/stories?id=eq.{story_filter}"
            "&status=eq.approved"
        )
        update_error = ""
        try:
            call(patch_url, key, "PATCH", {
                "status": "published",
                "published_at": now,
            })
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as exc:
            # The server may have committed the PATCH before the connection
            # failed. Always read the row back before reporting failure.
            detail = exc.read().decode("utf-8", "replace")[:200] if isinstance(exc, urllib.error.HTTPError) else str(exc)
            update_error = detail

        verify_url = (
            f"{url}/rest/v1/stories?select=id,status,published_at"
            f"&id=eq.{story_filter}&status=eq.published"
        )
        try:
            _, verify_raw = call(verify_url, key)
            rows = json.loads(verify_raw.decode("utf-8") or "[]")
            if not isinstance(rows, list):
                raise ValueError("Supabase returned an unexpected publication confirmation response.")
            confirmed = any(
                str(row.get("id")) == story_id and row.get("status") == "published"
                and row.get("published_at") for row in rows if isinstance(row, dict)
            )
            if confirmed:
                published += 1
                if targets_path:
                    with Path(targets_path).open("a", encoding="utf-8") as target_file:
                        target_file.write(f"story-{story_id}\n")
                print(f"publish-scheduled: confirmed published story {story_id}")
            else:
                detail = (" Update response: " + update_error) if update_error else ""
                failures.append(f"Publication was not confirmed for story {story_id}.{detail}")
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, ValueError, json.JSONDecodeError) as exc:
            detail = exc.read().decode("utf-8", "replace")[:200] if isinstance(exc, urllib.error.HTTPError) else str(exc)
            update_detail = (" Update response: " + update_error) if update_error else ""
            failures.append(f"Story {story_id}: publication read-back failed: {detail}.{update_detail}")

    print(f"publish-scheduled: {published} of {len(due)} due stories confirmed published")
    for failure in failures:
        print("::error title=Scheduled publication failed::" + failure)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
