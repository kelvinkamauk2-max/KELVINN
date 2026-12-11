#!/usr/bin/env python3
"""Send due Telegram items from the board's social queue.

Other channels are shared by hand from the board links, so this script only
touches rows with channel = Telegram. Run every 15 minutes by
.github/workflows/scheduled.yml.

Environment:
  SUPABASE_SERVICE_KEY   service_role key (GitHub secret)
  TELEGRAM_BOT_TOKEN     bot token from @BotFather (GitHub secret)
  TELEGRAM_CHAT_ID       channel or group id (GitHub secret)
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


def supabase(url, key, path, method="GET", payload=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(url + path, data=data, method=method, headers={
        "apikey": key,
        "Authorization": "Bearer " + key,
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    })
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def send_telegram(token, chat_id, text):
    body = json.dumps({"chat_id": chat_id, "text": text,
                       "disable_web_page_preview": False}).encode("utf-8")
    request = urllib.request.Request(
        f"https://api.telegram.org/bot{token}/sendMessage",
        data=body, method="POST",
        headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))


def main():
    key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    url = read_project_url()
    if not (key and url):
        print("post-social: SUPABASE_SERVICE_KEY not set; nothing sent")
        return 0
    if not (token and chat_id):
        print("post-social: Telegram bot secrets not set; queue left untouched")
        return 0

    now = datetime.now(timezone.utc).isoformat()
    path = (f"/rest/v1/social_posts?select=id,body,link,attempts&status=eq.queued"
            f"&channel=eq.Telegram&scheduled_at=lte.{urllib.parse.quote(now)}&limit=20")
    try:
        rows = json.loads(supabase(url, key, path).decode("utf-8") or "[]")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        if "social_posts" in detail:
            print("post-social: run supabase/migration-10-scheduling-social.sql first")
            return 0
        print("post-social: could not load the queue:", detail)
        return 1

    sent = failed = 0
    for post in rows:
        text = post["body"] + (("\n\n" + post["link"]) if post.get("link") else "")
        attempts = int(post.get("attempts") or 0) + 1
        try:
            result = send_telegram(token, chat_id, text)
            if not result.get("ok"):
                raise RuntimeError(result.get("description") or "Telegram said no")
            supabase(url, key, f"/rest/v1/social_posts?id=eq.{post['id']}", "PATCH",
                     {"status": "sent", "attempts": attempts,
                      "sent_at": datetime.now(timezone.utc).isoformat(), "last_error": ""})
            sent += 1
        except Exception as exc:  # noqa: BLE001 - report and continue
            try:
                supabase(url, key, f"/rest/v1/social_posts?id=eq.{post['id']}", "PATCH",
                         {"status": "failed", "attempts": attempts,
                          "last_error": str(exc)[:300]})
            except Exception:
                pass
            failed += 1
            print(f"post-social: failed {post['id']}: {exc}")

    print(f"post-social: {sent} sent, {failed} failed, {len(rows)} due")
    return 0


if __name__ == "__main__":
    sys.exit(main())
