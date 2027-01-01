#!/usr/bin/env python3
"""Build the IronTeal daily newsletter.

Combines the freshest headlines from news.json with the latest published
stories from Supabase, writes an editor's brief (OpenAI when configured,
otherwise a neutral fallback), and renders:

  newsletter/index.html          the current edition
  newsletter/<YYYY-MM-DD>.html   an archive copy per day

Run daily from the workflow after export-stories.js. Safe to run repeatedly;
missing keys or an offline API degrade to a fallback brief instead of failing.
"""

import argparse
import json
import os
import re
import sys
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path

BASE_URL = os.environ.get("SITE_BASE_URL", "https://ironteal.pages.dev").rstrip("/")
CATS = ["World", "Business", "Technology", "Football", "Health", "Music", "Arts"]
PER_CATEGORY = 2
MAX_HEADLINES = 14
MAX_STORIES = 5


def read_supabase_config(site):
    path = site / "supabase-config.js"
    if not path.exists():
        return None, None
    cfg = path.read_text(encoding="utf-8")
    url = re.search(r'var SUPABASE_URL\s*=\s*"([^"]+)"', cfg)
    key = re.search(r'var SUPABASE_ANON_KEY\s*=\s*"([^"]+)"', cfg)
    service = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    return (url.group(1), service or key.group(1)) if url and key else (None, None)


def fetch_published(url, key):
    if not url or not key:
        return []
    try:
        import httpx

        for endpoint, params in (
            (
                "published_briefs",
                {
                    "select": "id,title,dek,author_name,category,published_at,cover_url,sponsored,sponsor_name",
                    "order": "published_at.desc",
                    "limit": str(MAX_STORIES),
                },
            ),
            (
                "published_briefs",
                {
                    "select": "id,title,dek,author_name,category,published_at,cover_url",
                    "order": "published_at.desc",
                    "limit": str(MAX_STORIES),
                },
            ),
            (
                "stories",
                {
                    "select": "id,title,dek,author_name,category,published_at",
                    "status": "eq.published",
                    "order": "published_at.desc",
                    "limit": str(MAX_STORIES),
                },
            ),
        ):
            r = httpx.get(
                url.rstrip("/") + "/rest/v1/" + endpoint,
                params=params,
                headers={"apikey": key, "Authorization": "Bearer " + key},
                timeout=20,
                trust_env=False,
            )
            if r.status_code < 400:
                return r.json() or []
        r.raise_for_status()
    except Exception as exc:  # network, auth, parsing
        print("published stories unavailable:", exc)
        return []


def load_cover_manifest(site):
    path = Path(site) / "covers.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def story_cover(site, story, manifest=None):
    """Resolve CMS covers first, then verified story-keyed manifest records."""
    manifest = manifest if manifest is not None else load_cover_manifest(site)
    title = str(story.get("title") or "Story cover")
    entry = manifest.get("story-" + str(story.get("id") or ""), {})
    if not isinstance(entry, dict):
        entry = {}
    alt = str(entry.get("alt") or title)
    file_name = str(entry.get("file") or "").strip()
    if file_name:
        relative = Path(file_name)
        if not relative.is_absolute() and ".." not in relative.parts and relative.parts[:1] == ("covers",):
            if (Path(site) / relative).is_file():
                return BASE_URL + "/" + relative.as_posix(), alt, entry
    cover_url = str(story.get("cover_url") or "").strip()
    if cover_url.startswith(("https://", "http://")):
        return cover_url, alt, entry
    if cover_url and ".." not in Path(cover_url).parts:
        return BASE_URL + "/" + cover_url.lstrip("/"), alt, entry
    manifest_url = str(entry.get("url") or "").strip()
    if manifest_url.startswith(("https://", "http://")):
        return manifest_url, alt, entry
    return BASE_URL + "/og/newsroom-card.png", "IronTeal newsroom cover", entry


def fetch_newsletter_placements(url, key):
    """Return editor-approved, currently active newsletter story placements."""
    if not url or not key:
        return []
    try:
        import httpx
        response = httpx.get(
            url.rstrip("/") + "/rest/v1/editorial_story_placements",
            params={
                "select": "story_id,placement_key,sort_order,starts_at,ends_at,is_active",
                "placement_key": "in.(newsletter_lead,newsletter_support)",
                "is_active": "eq.true",
                "order": "sort_order.asc",
                "limit": "100",
            },
            headers={"apikey": key, "Authorization": "Bearer " + key},
            timeout=15,
            trust_env=False,
        )
        if response.status_code >= 400:
            return []
        now = datetime.now(ZoneInfo("UTC"))
        rows = []
        for row in response.json() or []:
            start = datetime.fromisoformat(str(row["starts_at"]).replace("Z", "+00:00")) if row.get("starts_at") else None
            end = datetime.fromisoformat(str(row["ends_at"]).replace("Z", "+00:00")) if row.get("ends_at") else None
            if (start is None or start <= now) and (end is None or end > now):
                rows.append(row)
        return sorted(rows, key=lambda row: (0 if row.get("placement_key") == "newsletter_lead" else 1, row.get("sort_order") or 0))
    except Exception as exc:
        print("newsletter story placements unavailable:", exc)
        return []


def order_newsletter_stories(published, placements):
    """Move explicitly placed newsletter stories ahead of the recent-story fallback."""
    by_id = {str(story.get("id")): story for story in published if story.get("id")}
    ordered = []
    seen = set()
    # Keep lead/support priority deterministic even when callers provide
    # placement rows in arbitrary order (for example, API or test fixtures).
    ordered_placements = sorted(
        placements or [],
        key=lambda row: (
            0 if row.get("placement_key") == "newsletter_lead" else 1,
            row.get("sort_order") or 0,
        ),
    )
    for placement in ordered_placements:
        story_id = str(placement.get("story_id") or "")
        story = by_id.get(story_id)
        if story and story_id not in seen:
            ordered.append(story)
            seen.add(story_id)
    for story in published:
        story_id = str(story.get("id") or "")
        if story_id and story_id not in seen:
            ordered.append(story)
            seen.add(story_id)
    return ordered[:MAX_STORIES]


def fetch_sponsor(url, key):
    """Latest live newsletter sponsor booking, if one exists."""
    if not url or not key:
        return None
    try:
        import httpx

        r = httpx.get(
            url.rstrip("/") + "/rest/v1/ad_orders",
            params={
                "select": "business,package,message,link_url",
                "status": "eq.live",
                "order": "created_at.desc",
                "limit": "8",
            },
            headers={"apikey": key, "Authorization": "Bearer " + key},
            timeout=15,
            trust_env=False,
        )
        if r.status_code >= 400:
            return None
        for row in r.json() or []:
            if "newsletter" not in (row.get("package") or "").lower():
                continue
            business = (row.get("business") or "").strip()
            if not business:
                continue
            link = (row.get("link_url") or "").strip()
            return {
                "business": business,
                "message": (row.get("message") or "").strip(),
                "link_url": link if link.lower().startswith(("http://", "https://")) else "",
            }
    except Exception as exc:  # table missing, network, parsing
        print("newsletter sponsor unavailable:", exc)
    return None


def pick_headlines(items):
    ranked = sorted(items, key=lambda i: i.get("date") or "", reverse=True)
    counts, seen, picked = {}, set(), []
    for item in ranked:
        link = item.get("link") or ""
        headline = (item.get("headline") or "").strip()
        if not link or not headline or link in seen:
            continue
        if item.get("outlet") == "IronTeal":
            continue
        category = item.get("category") or "News"
        if counts.get(category, 0) >= PER_CATEGORY:
            continue
        counts[category] = counts.get(category, 0) + 1
        seen.add(link)
        picked.append(item)
        if len(picked) >= MAX_HEADLINES:
            break
    return picked


def group_headlines(picked):
    groups = []
    for category in CATS:
        rows = [i for i in picked if (i.get("category") or "News") == category]
        if rows:
            groups.append({"category": category, "rows": rows})
    other = [i for i in picked if (i.get("category") or "News") not in CATS]
    if other:
        groups.append({"category": "More news", "rows": other})
    return groups


def fallback_intro(picked, stories):
    parts = []
    if stories:
        parts.append(f"{len(stories)} stor{'y' if len(stories) == 1 else 'ies'} from the IronTeal newsroom")
    cats = []
    for item in picked:
        category = item.get("category") or "News"
        if category not in cats:
            cats.append(category)
    if cats:
        parts.append("headlines across " + ", ".join(cats[:-1]) + (", and " + cats[-1] if len(cats) > 1 else cats[0]))
    if not parts:
        return "Today's brief is being assembled; the newsroom keeps publishing in the meantime."
    return "Today's edition: " + " and ".join(parts) + "."


def openai_intro(picked, stories):
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not api_key or not picked:
        return None
    try:
        from openai import OpenAI

        # The AI intro is optional: bound the provider call so a slow or unavailable
        # endpoint falls back to the deterministic brief before the workflow timeout.
        kwargs = {"api_key": api_key, "timeout": 20.0, "max_retries": 0}
        base = os.environ.get("OPENAI_BASE_URL", "").strip()
        if base:
            kwargs["base_url"] = base
        client = OpenAI(**kwargs)
        model = os.environ.get("OPENAI_MODEL", "").strip() or "gpt-4o-mini"
        lines = [f"- {i.get('headline')} ({i.get('outlet')}, {i.get('category')})" for i in picked[:12]]
        if stories:
            lines += [f"- Newsroom: {s.get('title')}" for s in stories]
        prompt = (
            "You are the editor of IronTeal, an independent global newsroom. "
            "Write one short paragraph (2-3 sentences, under 60 words) introducing today's digest "
            "for a browser newsletter page. Be plain, factual and neutral; do not invent details "
            "beyond the list. No greeting, no sign-off.\n\nToday's items:\n" + "\n".join(lines)
        )
        r = client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            temperature=0.4,
            max_tokens=180,
        )
        text = (r.choices[0].message.content or "").strip()
        return text or None
    except Exception as exc:
        print("openai brief unavailable:", exc)
        return None


def ensure_sitemap(site, out_dir):
    sitemap = site / "sitemap.xml"
    if not sitemap.exists():
        return
    text = sitemap.read_text(encoding="utf-8")
    locs = [f"{BASE_URL}/newsletter/"]
    for page in sorted(out_dir.glob("20??-??-??.html")):
        locs.append(f"{BASE_URL}/newsletter/{page.name}")
    missing = [loc for loc in locs if loc not in text]
    if not missing:
        return
    entry = "".join(f"  <url><loc>{loc}</loc></url>\n" for loc in missing)
    sitemap.write_text(text.replace("</urlset>", entry + "</urlset>", 1), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site-dir", default=str(Path(__file__).resolve().parent.parent))
    args = parser.parse_args()
    site = Path(args.site_dir).resolve()

    news_path = site / "news.json"
    if not news_path.exists():
        print("::error title=Newsletter input missing::news.json was not found; refusing to leave yesterday’s edition in place.")
        return 1
    data = json.loads(news_path.read_text(encoding="utf-8"))
    picked = pick_headlines(data.get("items", []))
    if not picked:
        print("::error title=No newsletter headlines::No eligible headlines were found; refusing to leave yesterday’s edition in place.")
        return 1

    url, key = read_supabase_config(site)
    published = fetch_published(url, key)
    sponsor = fetch_sponsor(url, key)
    manifest = load_cover_manifest(site)
    stories = []
    for s in published:
        cover_url, cover_alt, cover_entry = story_cover(site, s, manifest)
        stories.append({
            "title": s.get("title") or "Untitled",
            "dek": s.get("dek") or "",
            "author_name": s.get("author_name") or "IronTeal",
            "category": s.get("category") or "News",
            "sponsored": bool(s.get("sponsored")),
            "sponsor_name": (s.get("sponsor_name") or "").strip(),
            "cover_url": cover_url,
            "cover_alt": cover_alt,
            "cover_creator": cover_entry.get("creator") or "",
            "cover_creator_url": cover_entry.get("creator_url") or "",
            "cover_provider": cover_entry.get("provider") or "",
            "cover_landing": cover_entry.get("landing") or "",
            "cover_license": cover_entry.get("license") or "",
            "cover_license_url": cover_entry.get("license_url") or "",
            "cover_author_supplied": bool(cover_entry.get("author_supplied")),
            "url": f"{BASE_URL}/stories/{s.get('id')}.html",
        })

    intro = openai_intro(picked, stories)
    used_ai = bool(intro)
    if not intro:
        intro = fallback_intro(picked, stories)

    from jinja2 import Environment, FileSystemLoader

    env = Environment(loader=FileSystemLoader(str(Path(__file__).resolve().parent)), autoescape=True)
    template = env.get_template("newsletter-template.html")

    today = datetime.now(ZoneInfo('Africa/Nairobi')).date()
    out_dir = site / "newsletter"
    out_dir.mkdir(exist_ok=True)

    editions = []
    for page in sorted(out_dir.glob("20??-??-??.html"), reverse=True):
        try:
            day = datetime.strptime(page.stem, "%Y-%m-%d").date()
        except ValueError:
            continue
        if day == today:
            continue
        editions.append({
            "href": page.name,
            "label": day.strftime("%A, %d %B %Y").replace(" 0", " "),
        })

    html = template.render(
        edition_date=today.strftime("%A, %d %B %Y").replace(" 0", " "),
        intro=intro,
        stories=stories,
        groups=group_headlines(picked),
        count=len(picked),
        editions=editions,
        sponsor=sponsor,
    )

    (out_dir / "index.html").write_text(html, encoding="utf-8")
    (out_dir / f"{today.isoformat()}.html").write_text(html, encoding="utf-8")
    ensure_sitemap(site, out_dir)

    print(f"newsletter: {len(picked)} headlines, {len(stories)} newsroom stories, "
          f"brief={'ai' if used_ai else 'fallback'}, sponsor={'yes' if sponsor else 'none'} "
          f"-> newsletter/index.html")
    return 0


if __name__ == "__main__":
    sys.exit(main())
