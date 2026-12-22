#!/usr/bin/env python3
"""Instant multi-channel distribution for published stories.

Sends newly published IronTeal stories to:
  - Telegram: a channel/group via a bot (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID)
  - WhatsApp: your own number via CallMeBot (WHATSAPP_PHONE, WHATSAPP_APIKEY)

Run from the daily workflow (continue-on-error) or by hand after publishing:

  python scripts/distribute.py                 # new stories since last run
  python scripts/distribute.py --story <id>    # force one story now
  python scripts/distribute.py --init          # mark current stories as seen

State lives in distributed.json so nothing posts twice. On the very first run
without state, every existing story is marked as already handled instead of
flooding the channels with old links. Without the secrets above the script
is a no-op, so the workflow step never fails the site build.
"""

import argparse
import html
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

BASE_URL = os.environ.get("SITE_BASE_URL", "https://kelvinkamauk2-max.github.io/KELVINN").rstrip("/")


def read_supabase_config(site):
    cfg = (site / "supabase-config.js").read_text(encoding="utf-8")
    url = re.search(r'var SUPABASE_URL\s*=\s*"([^"]+)"', cfg)
    key = re.search(r'var SUPABASE_ANON_KEY\s*=\s*"([^"]+)"', cfg)
    return (url.group(1), key.group(1)) if url and key else (None, None)


def fetch_published(url, key):
    if not url or not key:
        return []
    import httpx

    r = httpx.get(
        url.rstrip("/") + "/rest/v1/published_briefs",
        params={
            "select": "id,title,dek,category,author_name,published_at",
            "order": "published_at.desc",
            "limit": "50",
        },
        headers={"apikey": key, "Authorization": "Bearer " + key},
        timeout=25,
        trust_env=False,
    )
    r.raise_for_status()
    return r.json() or []


def story_link(story):
    return f"{BASE_URL}/stories/{story['id']}.html"


def telegram_text(story):
    title = html.escape(story.get("title") or "Untitled")
    dek = html.escape(story.get("dek") or "")
    return (
        f"<b>{title}</b>\n"
        + (dek + "\n\n" if dek else "\n")
        + f'Read on IronTeal: <a href="{story_link(story)}">full story</a>'
    )


def whatsapp_text(story):
    lines = [story.get("title") or "Untitled"]
    if story.get("dek"):
        lines.append(story["dek"])
    lines.append("Read on IronTeal: " + story_link(story))
    return "\n".join(lines)


def send_telegram(story, token, chat_id):
    import httpx

    r = httpx.post(
        f"https://api.telegram.org/bot{token}/sendMessage",
        json={"chat_id": chat_id, "text": telegram_text(story),
              "parse_mode": "HTML", "disable_web_page_preview": False},
        timeout=20,
        trust_env=False,
    )
    if not r.is_success or not r.json().get("ok"):
        raise RuntimeError(f"telegram {r.status_code}: {r.text[:200]}")


def send_whatsapp(story, phone, apikey):
    import httpx

    r = httpx.get(
        "https://api.callmebot.com/whatsapp.php",
        params={"phone": phone, "apikey": apikey, "text": whatsapp_text(story)},
        timeout=25,
        trust_env=False,
    )
    if not r.is_success:
        raise RuntimeError(f"whatsapp {r.status_code}: {r.text[:200]}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site-dir", default=str(Path(__file__).resolve().parent.parent))
    parser.add_argument("--story", help="force-send this story id even if already handled")
    parser.add_argument("--init", action="store_true", help="mark current stories as seen without sending")
    args = parser.parse_args()
    site = Path(args.site_dir).resolve()

    url, key = read_supabase_config(site)
    stories = fetch_published(url, key)
    if not stories:
        print("distribute: no published stories")
        return 0

    state_path = site / "distributed.json"
    state = json.loads(state_path.read_text(encoding="utf-8")) if state_path.exists() else None

    if args.init or state is None:
        stories_by_id = {s["id"]: {"telegram": "init", "whatsapp": "init"} for s in stories}
        state = {"bootstrapped_at": datetime.now(timezone.utc).isoformat(), "stories": stories_by_id}
        state_path.write_text(json.dumps(state, indent=1), encoding="utf-8")
        print(f"distribute: state bootstrapped with {len(stories)} existing stories; nothing sent")
        return 0

    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    phone = os.environ.get("WHATSAPP_PHONE", "").strip()
    apikey = os.environ.get("WHATSAPP_APIKEY", "").strip()
    channels = []
    if token and chat_id:
        channels.append("telegram")
    if phone and apikey:
        channels.append("whatsapp")
    if not channels:
        missing = []
        if not token: missing.append("TELEGRAM_BOT_TOKEN")
        if not chat_id: missing.append("TELEGRAM_CHAT_ID")
        if not phone: missing.append("WHATSAPP_PHONE")
        if not apikey: missing.append("WHATSAPP_APIKEY")
        message = (
            "## Social distribution not configured\\n\\n"
            "No Telegram or WhatsApp messages were sent. Add the following GitHub Actions repository secrets to enable delivery: "
            + ", ".join("`" + name + "`" for name in missing)
            + ". Telegram requires a bot token and channel/group chat ID; WhatsApp requires a CallMeBot phone number and API key.\\n"
        )
        print("distribute: no channels configured; missing secrets: " + ", ".join(missing))
        summary = os.environ.get("GITHUB_STEP_SUMMARY")
        if summary:
            with open(summary, "a", encoding="utf-8") as out:
                out.write(message)
        return 0

    targets = stories
    if args.story:
        targets = [s for s in stories if s["id"] == args.story]
        if not targets:
            print("distribute: story not found among published stories")
            return 1

    sent, failed = 0, 0
    for story in targets:
        record = state["stories"].setdefault(story["id"], {})
        for channel in channels:
            if record.get(channel) == "sent" and not args.story:
                continue
            try:
                if channel == "telegram":
                    send_telegram(story, token, chat_id)
                else:
                    send_whatsapp(story, phone, apikey)
                record[channel] = "sent"
                print(f"distribute: {channel} sent — {story.get('title')}")
                sent += 1
            except Exception as exc:
                record[channel] = "error"
                failed += 1
                print(f"distribute: {channel} failed — {exc}")

    state_path.write_text(json.dumps(state, indent=1), encoding="utf-8")
    print(f"distribute: {sent} sent, {failed} failed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
