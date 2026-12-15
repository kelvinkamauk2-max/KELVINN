#!/usr/bin/env python3
"""Strip a leading 'Headline:' / 'Title:' label from story titles in Supabase.

The writing model occasionally copies the prompt's '# Headline' shape into the
story title. New drafts are cleaned in auto_writer/publish_site; this repairs
rows already stored. Idempotent: prints 0 and exits 0 when nothing matches.
"""

import json
import os
import re
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SITE_DIR = os.path.dirname(HERE)
LABEL = re.compile(r"^\s*(?:headline|title)\s*[:\-–—]\s*", re.I)


def clean(title):
    t = str(title or "").strip()
    while LABEL.match(t):
        t = LABEL.sub("", t, count=1).strip()
    return t


def main():
    cfg = open(os.path.join(SITE_DIR, "supabase-config.js"), encoding="utf-8").read()
    m = re.search(r'SUPABASE_URL\s*=\s*"([^"]+)"', cfg)
    key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    if not m or not key:
        print("fix-titles: SUPABASE_URL or SUPABASE_SERVICE_KEY missing; nothing to repair.")
        return 0
    url = m.group(1).rstrip("/")
    req = urllib.request.Request(
        url + "/rest/v1/stories?select=id,title&order=created_at.desc&limit=1000",
        headers={"apikey": key, "Authorization": "Bearer " + key,
                 "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        rows = json.loads(r.read().decode("utf-8"))
    fixed = 0
    for row in rows:
        raw = row.get("title")
        cleaned = clean(raw)
        if not cleaned or cleaned == raw:
            continue
        patch = urllib.request.Request(
            url + "/rest/v1/stories?id=eq." + urllib.parse.quote(str(row["id"])),
            data=json.dumps({"title": cleaned}).encode("utf-8"), method="PATCH",
            headers={"apikey": key, "Authorization": "Bearer " + key,
                     "Content-Type": "application/json", "Prefer": "return=minimal"})
        with urllib.request.urlopen(patch, timeout=30):
            pass
        print("fixed: %r -> %r" % (raw, cleaned))
        fixed += 1
    print("fix-titles: %d title(s) repaired." % fixed)
    return 0


if __name__ == "__main__":
    sys.exit(main())
