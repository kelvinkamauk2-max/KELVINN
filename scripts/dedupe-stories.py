#!/usr/bin/env python3
"""Unpublish same-day duplicate coverage: keep the earliest story per beat.

A second daily-desk run used to publish another article for beats already
covered that morning, because outlet headlines get reworded. daily_desk now
skips covered beats; this script repairs runs made before that guard existed.

Keeps the earliest published story per category for the day, sets later
same-day duplicates back to draft (so they leave published_briefs), removes
their static pages and thumbnails, then the exporter rebuilds sitemap/feed.

Needs SUPABASE_SERVICE_KEY. Run from the repo root:
    python scripts/dedupe-stories.py            # today (UTC)
    python scripts/dedupe-stories.py --day 2026-12-15 --dry-run
"""

import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
SITE_DIR = os.path.dirname(HERE)


def config():
    text = open(os.path.join(SITE_DIR, "supabase-config.js"), encoding="utf-8").read()
    url = re.search(r'SUPABASE_URL\s*=\s*"([^"]+)"', text)
    key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    if not url or not key:
        raise SystemExit("SUPABASE_URL missing from supabase-config.js or SUPABASE_SERVICE_KEY not set")
    return url.group(1).rstrip("/"), key


def request(url, key, method="GET", payload=None, params=""):
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        url + "/rest/v1/stories" + params, data=body, method=method,
        headers={"apikey": key, "Authorization": "Bearer " + key,
                 "Content-Type": "application/json",
                 "Accept": "application/json", "Prefer": "return=minimal"})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
    return json.loads(raw.decode("utf-8")) if raw else None


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--day", default=date.today().isoformat())
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    url, key = config()
    params = ("?select=id,category,title,published_at&status=eq.published"
              "&published_at=gte." + args.day + "T00:00:00&order=published_at.asc")
    rows = request(url, key, params=params) or []

    by_beat = defaultdict(list)
    for row in rows:
        if row.get("id") and row.get("category"):
            by_beat[row["category"]].append(row)

    dupes = []
    for beat, items in sorted(by_beat.items()):
        items.sort(key=lambda r: (r.get("published_at") or "", str(r.get("id"))))
        if len(items) > 1:
            print("%s: keeping %r, removing %d later duplicate(s)" %
                  (beat, items[0].get("title", "")[:70], len(items) - 1))
            dupes.extend(items[1:])

    if not dupes:
        print("No same-day duplicates for %s." % args.day)
        return 0
    if args.dry_run:
        for d in dupes:
            print("  would unpublish %s  %s" % (d["id"], (d.get("title") or "")[:80]))
        return 0

    for d in dupes:
        if request(url, key, method="PATCH", payload={"status": "draft"},
                   params="?id=eq." + urllib.parse.quote(str(d["id"]))) is None:
            print("  unpublished %s" % d["id"])
    for rel in ("stories/%s.html", "thumbs/%s.png"):
        for d in dupes:
            p = os.path.join(SITE_DIR, rel % d["id"])
            if os.path.exists(p):
                os.unlink(p)
                print("  removed %s" % rel % d["id"])
    print("Unpublished %d duplicate story(ies) for %s." % (len(dupes), args.day))
    return 0


if __name__ == "__main__":
    sys.exit(main())
