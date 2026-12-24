#!/usr/bin/env python3
"""Scheduled IronTeal news-bot runner.

The runner polls Supabase-controlled settings, collects fresh RSS/NewsAPI
headlines, and invokes the existing research/fact-checking desk. Every generated article is submitted with status='submitted' to the editor review queue.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BEATS = ["World", "Business", "Technology", "Health", "Football", "Music", "Arts"]
ROOT = Path(__file__).resolve().parent.parent


def supabase_url(site_dir):
    value = os.environ.get("SUPABASE_URL", "").strip()
    if value:
        return value.rstrip("/")
    config = (site_dir / "supabase-config.js").read_text(encoding="utf-8")
    match = re.search(r'var SUPABASE_URL\s*=\s*"([^"]+)"', config)
    if not match:
        raise RuntimeError("SUPABASE_URL is not configured.")
    return match.group(1).rstrip("/")


def api(base, key, path, method="GET", payload=None, prefer="return=representation"):
    url = base + "/rest/v1/" + path
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"apikey": key, "Content-Type": "application/json", "Accept": "application/json", "Prefer": prefer}
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = "Bearer " + key
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=35) as response:
            raw = response.read().decode("utf-8")
            return response.status, json.loads(raw) if raw.strip() else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")
        raise RuntimeError("Supabase HTTP %s: %s" % (exc.code, detail[:500])) from exc
    except urllib.error.URLError as exc:
        raise RuntimeError("Supabase connection failed: %s" % exc.reason) from exc


def parse_time(value):
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None


def processed_source_payload(matches, processed):
    """Return dedupe rows only for matched sources whose drafts were submitted."""
    matched = {
        str(item.get("link") or "").strip(): item
        for item in matches
        if isinstance(item, dict) and str(item.get("link") or "").strip()
    }
    payload, added = [], set()
    for result in processed:
        if not isinstance(result, dict):
            continue
        link = str(result.get("link") or "").strip()
        source = matched.get(link)
        if not source or link in added:
            continue
        added.add(link)
        category = source.get("category")
        payload.append({
            "link": link,
            "headline": str(source.get("headline") or "")[:500],
            "category": category if category in BEATS else "World",
        })
    return payload


def run_command(command, cwd, env):
    print("$ " + " ".join(str(x) for x in command), flush=True)
    return subprocess.run(command, cwd=str(cwd), env=env, text=True, capture_output=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site-dir", default=str(ROOT))
    args = parser.parse_args()
    site_dir = Path(args.site_dir).resolve()
    key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    if not key:
        raise SystemExit("SUPABASE_SERVICE_KEY is required in GitHub Actions secrets.")
    base = supabase_url(site_dir)
    env = os.environ.copy()
    env["SUPABASE_URL"] = base
    env["SUPABASE_SERVICE_KEY"] = key

    try:
        status, rows = api(base, key, "news_bot_settings?select=*&id=eq.1&limit=1")
    except RuntimeError as exc:
        if "Supabase HTTP 404" in str(exc):
            print("News bot migration 36 is not installed; scheduler safely skipped.")
            return 0
        raise
    if status >= 400 or not rows:
        raise SystemExit("News bot settings are missing. Run Migration 36 first.")
    settings = rows[0]
    if not settings.get("enabled"):
        print("News bots are disabled; scheduler check skipped.")
        return 0

    now = datetime.now(timezone.utc)
    last_run = parse_time(settings.get("last_run_at"))
    interval = max(15, min(1440, int(settings.get("interval_minutes") or 360)))
    due = last_run is None or now >= last_run + timedelta(minutes=interval)
    forced = bool(settings.get("force_run"))
    mode = settings.get("trigger_mode") or "schedule"
    keyword_mode = mode in ("keywords", "both")
    if not due and not forced and not keyword_mode:
        print("No scheduled run is due.")
        return 0

    if forced:
        trigger = "manual"
    elif due and mode in ("schedule", "both"):
        trigger = "schedule"
    else:
        trigger = "keyword" if keyword_mode else "schedule"

    if due and mode in ("schedule", "both") or forced:
        selected = [x for x in (settings.get("beats") or BEATS) if x in BEATS]
    else:
        selected = []

    rss = run_command(["node", str(site_dir / "scripts" / "fetch-news.js")], site_dir, env)
    print(rss.stdout[-5000:])
    if rss.returncode:
        raise SystemExit("RSS source collection failed: " + rss.stderr[-1500:])
    newsapi_last = parse_time(settings.get("newsapi_last_fetch_at"))
    newsapi_interval = max(60, min(1440, int(settings.get("newsapi_interval_minutes") or 360)))
    newsapi_due = bool(env.get("NEWSAPI_KEY")) and (
        newsapi_last is None or now >= newsapi_last + timedelta(minutes=newsapi_interval)
    )
    if newsapi_due:
        newsapi = run_command([sys.executable, str(site_dir / "scripts" / "fetch-newsapi.py")], site_dir, env)
        print(newsapi.stdout[-3000:])
        # Record the attempt even on provider errors so a bad key or rate
        # limit does not cause another API request on every 15-minute poll.
        api(base, key, "news_bot_settings?id=eq.1", "PATCH", {
            "newsapi_last_fetch_at": now.isoformat(), "updated_at": now.isoformat()
        }, "return=minimal")
        if newsapi.returncode:
            print("NewsAPI returned an error; continuing with available RSS headlines: " + newsapi.stderr[-1000:])
    else:
        print("NewsAPI refresh is not due or NEWSAPI_KEY is not configured; using RSS headlines.")

    news_path = site_dir / "news.json"
    data = json.loads(news_path.read_text(encoding="utf-8"))
    items = [x for x in (data.get("items") or []) if isinstance(x, dict)]
    seen_status, seen_rows = api(base, key, "news_bot_seen_sources?select=link&order=first_seen_at.desc&limit=2000")
    seen_links = {x.get("link") for x in (seen_rows or [])}
    fresh_items = [
        item for item in items
        if not str(item.get("link") or "").strip() or str(item.get("link") or "").strip() not in seen_links
    ]
    matches = []
    keywords = [str(x).strip().lower() for x in (settings.get("keywords") or []) if str(x).strip()]
    if keyword_mode and keywords:
        for item in fresh_items:
            headline = str(item.get("headline") or "")
            summary = str(item.get("summary") or "")
            link = str(item.get("link") or "")
            category = item.get("category")
            haystack = (headline + " " + summary).lower()
            if link and link not in seen_links and category in (settings.get("beats") or BEATS) and any(k in haystack for k in keywords):
                matches.append(item)

    if trigger == "keyword":
        if not matches:
            if forced:
                selected = [x for x in (settings.get("beats") or BEATS) if x in BEATS]
                trigger = "manual"
            else:
                print("No new headline matched the configured breaking-news keywords.")
                return 0
        else:
            selected = list(dict.fromkeys(x.get("category") for x in matches if x.get("category") in BEATS))
            selected = selected[:int(settings.get("max_articles_per_run") or 4)]
    elif trigger == "manual" and not selected:
        selected = [x for x in (settings.get("beats") or BEATS) if x in BEATS]

    if not selected:
        print("No eligible coverage beats are configured.")
        return 0
    selected = selected[:int(settings.get("max_articles_per_run") or 4)]

    # Keyword-triggered runs give the research desk only the matching new
    # headlines, preventing an unrelated story from being drafted by accident.
    run_items = matches if trigger == "keyword" else fresh_items
    if trigger == "keyword" and not run_items:
        return 0

    insert_status, run_rows = api(base, key, "news_bot_runs", "POST", {
        "trigger_type": trigger, "status": "running",
        "headlines_checked": len(items), "beats": selected,
        "summary": "Starting scheduled news research and editorial draft generation."
    })
    run_id = run_rows[0]["id"] if isinstance(run_rows, list) and run_rows else None
    if due and mode in ("schedule", "both") or forced:
        api(base, key, "news_bot_settings?id=eq.1", "PATCH", {
            "last_run_at": now.isoformat(), "force_run": False, "updated_at": now.isoformat()
        }, "return=minimal")
    elif forced:
        api(base, key, "news_bot_settings?id=eq.1", "PATCH", {"force_run": False}, "return=minimal")

    temp_dir = None
    try:
        temp_dir = tempfile.TemporaryDirectory(prefix="ironteal-newsbot-")
        temp_site = Path(temp_dir.name)
        temp_site.joinpath("news.json").write_text(
            json.dumps({"items": run_items}, ensure_ascii=False), encoding="utf-8")
        preflight = run_command([sys.executable, str(site_dir / "scripts" / "test_model.py")], site_dir, env)
        print(preflight.stdout[-2500:])
        if preflight.returncode:
            raise RuntimeError("AI writing API preflight failed. Check OPENAI_API_KEY, OPENAI_BASE_URL and OPENAI_MODEL. " + preflight.stderr[-1200:])
        result_file = Path(temp_dir.name) / "processed-sources.json"
        desk = run_command([
            sys.executable, "daily_desk.py", "--site-dir", str(temp_site),
            "--beats", ",".join(selected), "--attempts", "1",
            "--result-json", str(result_file)
        ], site_dir / "research-kit", env)
        print(desk.stdout[-10000:])
        if desk.returncode:
            raise RuntimeError("Research desk failed: " + desk.stderr[-2000:] + desk.stdout[-2000:])
        queued = len(re.findall(r"submitted .* to the board queue", desk.stdout, re.I))
        processed = json.loads(result_file.read_text(encoding="utf-8")) if result_file.exists() else []
        if not isinstance(processed, list):
            raise RuntimeError("Research desk returned an invalid processed-source report.")
        payload = processed_source_payload(run_items, processed)
        if payload:
            api(base, key, "news_bot_seen_sources?on_conflict=link", "POST", payload, "resolution=ignore-duplicates,return=minimal")
        summary = "Drafting completed. %d article(s) submitted to the editorial review queue." % queued
        api(base, key, "news_bot_runs?id=eq." + urllib.parse.quote(run_id, safe=""), "PATCH", {
            "status": "success", "finished_at": datetime.now(timezone.utc).isoformat(),
            "drafts_queued": queued, "summary": summary
        }, "return=minimal")
        print(summary)
        return 0
    except Exception as exc:
        if run_id:
            api(base, key, "news_bot_runs?id=eq." + urllib.parse.quote(run_id, safe=""), "PATCH", {
                "status": "failed", "finished_at": datetime.now(timezone.utc).isoformat(),
                "summary": str(exc)[:1000]
            }, "return=minimal")
        raise
    finally:
        if temp_dir:
            temp_dir.cleanup()


if __name__ == "__main__":
    sys.exit(main())
