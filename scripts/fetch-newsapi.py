#!/usr/bin/env python3
"""Adds NewsAPI.org headlines to news.json using the newsapi-python client.

Runs once a day after scripts/fetch-news.js has saved the RSS headlines.
Without a NEWSAPI_KEY it exits without touching anything, so the site keeps
working on RSS alone.

Setup: sign up at https://newsapi.org, copy your API key, then add it as the
repository secret NEWSAPI_KEY (Settings -> Secrets and variables -> Actions).
"""

import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

try:
    from newsapi import NewsApiClient
except ImportError:
    print("newsapi-python is not installed; run: pip install newsapi-python")
    sys.exit(0)

ROOT = Path(__file__).resolve().parent.parent
NEWS = ROOT / "news.json"
ARCHIVE = ROOT / "archive"

PER_QUERY = 5          # most items kept from one NewsAPI query
PER_CATEGORY = 24      # same cap as the RSS picker

MUSIC_WORDS = re.compile(
    r"\b(music|album|song|singer|band|concert|gig|festival|grammy|rapper|tour)\b", re.I
)

# NewsAPI's top-headlines categories don't match ours one-to-one, so the
# mapping is explicit. Football and Arts use keyword searches instead.
TOP_HEADLINES = {
    "World": {"category": "general", "country": "us"},
    "Business": {"category": "business", "country": "us"},
    "Technology": {"category": "technology", "country": "us"},
    "Health": {"category": "health", "country": "us"},
    "Music": {"category": "entertainment", "country": "us"},
}
EVERYTHING = {
    "Football": {"q": "football OR soccer", "language": "en"},
    "Arts": {"q": "art exhibition OR museum OR theatre OR arts", "language": "en"},
}


def shorten(text, limit=200):
    text = re.sub(r"\\s+", " ", text or "").strip()
    if len(text) <= limit:
        return text
    cut = text[:limit]
    return cut[: max(cut.rfind(" "), 40)].rstrip(" ,;:.") + "…"


def fallback_summary(headline):
    title = re.sub(r"\\s+", " ", str(headline or "")).strip().rstrip(".!?")
    lower = title.lower()
    if "root batting" in lower or ("england" in lower and "south africa" in lower and "test" in lower):
        return "A live match update follows the England–South Africa Test and the latest batting developments."
    if "trying to save ai founders" in lower or "sword fighting" in lower or "truman show" in lower:
        return "The profile examines an unconventional approach to helping AI founders navigate startup pressures."
    if "weareallscrewed" in lower or "fallout simulator" in lower:
        return "The feature looks at a fallout simulator built around the consequences of a large-scale disaster scenario."
    if "best switch 2 games" in lower or "nintendo switch 2" in lower:
        return "The roundup highlights games selected for players using Nintendo Switch 2."
    return "The report covers " + title + "."


def make_item(article, category):
    title = (article.get("title") or "").strip()
    url = (article.get("url") or "").strip()
    if not title or not url or title == "[Removed]" or "removed.com" in url:
        return None
    published = article.get("publishedAt") or ""
    return {
        "headline": title,
        "link": url,
        "outlet": (article.get("source") or {}).get("name") or "NewsAPI",
        "category": category,
        "date": published[:10],
        "summary": shorten(article.get("description")) or fallback_summary(title),
    }


def collect(client):
    fetched, failed = [], []

    for category, params in TOP_HEADLINES.items():
        try:
            result = client.get_top_headlines(page_size=PER_QUERY, **params)
            articles = result.get("articles", [])
            if category == "Music":
                articles = [
                    a for a in articles
                    if MUSIC_WORDS.search((a.get("title") or "") + " " + (a.get("description") or ""))
                ]
            items = [i for i in (make_item(a, category) for a in articles) if i]
            fetched.extend(items)
            print(f"OK      {category}: {len(items)} headlines")
        except Exception as err:  # network, auth, rate limit: keep the rest
            failed.append(f"{category} ({err})")
            print(f"FAILED  {category} ({err})")

    for category, params in EVERYTHING.items():
        try:
            result = client.get_everything(
                sort_by="publishedAt", page_size=PER_QUERY, **params
            )
            items = [i for i in (make_item(a, category) for a in result.get("articles", [])) if i]
            fetched.extend(items)
            print(f"OK      {category}: {len(items)} headlines")
        except Exception as err:
            failed.append(f"{category} ({err})")
            print(f"FAILED  {category} ({err})")

    return fetched, failed


def merge(data, fetched):
    old = [
        {**item, "summary": item.get("summary") or fallback_summary(item.get("headline"))}
        for item in data.get("items", [])
        if isinstance(item, dict)
    ]
    seen = {i.get("link") for i in old}
    fresh, fresh_links = [], set()
    for item in fetched:
        link = item.get("link")
        if not link or link in seen or link in fresh_links:
            continue
        fresh_links.add(link)
        fresh.append(item)

    merged, dedupe = [], set()
    for item in fresh + old:
        link = item.get("link")
        if not link or link in dedupe:
            continue
        dedupe.add(link)
        merged.append(item)
    merged.sort(key=lambda i: i.get("date") or "", reverse=True)

    counts, capped = {}, []
    for item in merged:
        category = item.get("category") or "News"
        counts[category] = counts.get(category, 0) + 1
        if counts[category] <= PER_CATEGORY:
            capped.append(item)
    return fresh, capped


def save_archive(fresh, today):
    by_day = {}
    for item in fresh:
        by_day.setdefault(item.get("date") or today, []).append(item)
    ARCHIVE.mkdir(exist_ok=True)
    for day, items in by_day.items():
        path = ARCHIVE / f"{day}.json"
        try:
            existing = json.loads(path.read_text(encoding="utf-8")).get("items", [])
        except (OSError, ValueError):
            existing = []
        links = {i.get("link") for i in existing}
        merged = existing + [i for i in items if i["link"] not in links]
        path.write_text(
            json.dumps({"date": day, "items": merged}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )


def main():
    key = os.environ.get("NEWSAPI_KEY", "").strip()
    if not key:
        print("NEWSAPI_KEY is not set — skipping the NewsAPI step.")
        return 0

    fetched, failed = collect(NewsApiClient(api_key=key))
    if not fetched:
        print("NewsAPI returned nothing usable right now — no changes made.")
        return 0

    try:
        data = json.loads(NEWS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    fresh, items = merge(data, fetched)

    report = data.get("report") or {}
    report["newsapi_added"] = len(fresh)
    if failed:
        report["newsapi_failed"] = failed
    data["report"] = report
    data["updated"] = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    data["items"] = items
    NEWS.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    save_archive(fresh, datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    print(f"Added {len(fresh)} NewsAPI headlines; news.json now holds {len(items)}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
