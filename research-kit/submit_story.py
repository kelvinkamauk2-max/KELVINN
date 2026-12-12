#!/usr/bin/env python3
"""Submit the newest research article to the newsroom board as a draft for review.

Run from inside research-kit/ (the daily GitHub Action does):
    python submit_story.py --site-dir ..
    python submit_story.py --site-dir .. --category Technology

It reads the newest Markdown draft in articles/, converts it to the newsroom's
plain-paragraph body format, and inserts a story with status "submitted".
Nothing becomes public until the editor presses Publish in Board -> Queue.

Credentials: SUPABASE_SERVICE_KEY (repository secret) and the project URL from
supabase-config.js (or SUPABASE_URL). Without the key the script logs a note and
exits 0, so the rest of the daily run is untouched.
"""
import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

from publish_site import newest_article, parse_article, read_author

NOTE = (
    "Written overnight by the IronTeal research desk from public sources. "
    "Check every name, number and quote, edit if needed, then publish."
)


def md_to_plain(md):
    """Markdown-ish draft -> the plain paragraphs the story pages render."""
    text = md.replace("\r\n", "\n")

    def link(m):
        label, url = m.group(1), m.group(2)
        return label if label.strip() == url.strip() else "%s (%s)" % (label, url)

    text = re.sub(r"!\[[^\]]*\]\((https?://[^)\s]+)\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", link, text)
    text = re.sub(r"https?://[^\s)]+", lambda m: m.group(0), text)

    out = []
    for raw in text.split("\n"):
        line = raw.strip()
        if line in ("---", "***", "___"):
            out.append("")
            continue
        heading = re.match(r"^#{2,6}\s+(.+)$", line)
        if heading:
            out.append("## " + heading.group(1).strip())
            continue
        if line.startswith("> "):
            line = line[2:]
        line = re.sub(r"^[-*]\s+", "\u2022 ", line)
        line = re.sub(r"\*\*(.+?)\*\*", r"\1", line)
        line = re.sub(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)", r"\1", line)
        line = re.sub(r"`([^`]+)`", r"\1", line)
        out.append(line)

    body = "\n".join(out)
    body = re.sub(r"\n{3,}", "\n\n", body).strip()
    return body


def read_setting(site_dir, name):
    path = os.path.join(site_dir, "supabase-config.js")
    try:
        with open(path, encoding="utf-8") as f:
            txt = f.read()
    except OSError:
        return ""
    m = re.search(name + r'\s*=\s*"([^"]+)"', txt)
    return m.group(1) if m else ""


def request(base, key, path_and_query, method="GET", payload=None):
    url = base.rstrip("/") + "/rest/v1/" + path_and_query
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("apikey", key)
    req.add_header("Authorization", "Bearer " + key)
    req.add_header("Content-Type", "application/json")
    req.add_header("Prefer", "return=minimal")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read().decode("utf-8")
            return r.status, (json.loads(raw) if raw.strip() else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except urllib.error.URLError as e:
        return 0, str(e.reason)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--site-dir", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument("--category", default="Technology")
    args = ap.parse_args()
    site_dir = os.path.abspath(args.site_dir)

    url = os.environ.get("SUPABASE_URL", "") or read_setting(site_dir, "SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    if not url or not key:
        print("Research desk: SUPABASE_SERVICE_KEY is not set; the draft was not submitted.")
        print("Add it under GitHub -> Settings -> Secrets and variables -> Actions, then re-run.")
        return 0

    src = newest_article()
    if not src:
        print("Research desk: no article draft found in research-kit/articles/.")
        return 0
    with open(src, encoding="utf-8") as f:
        title, dek, body_md = parse_article(f.read())
    if not title:
        print("Research desk: the newest draft has no '# Headline'; not submitted.")
        return 0
    body = md_to_plain(body_md)
    if len(body) < 200:
        print("Research desk: the draft body is too short to submit (%d characters)." % len(body))
        return 0

    quoted = urllib.parse.quote(title, safe="")
    st, res = request(url, key, "stories?select=id&title=eq." + quoted + "&limit=1")
    if st == 0:
        print("Research desk: could not reach Supabase (%s)." % res)
        return 0
    if st >= 400:
        print("Research desk: Supabase refused the duplicate check (%s): %s" % (st, str(res)[:200]))
        return 0
    if res:
        print("Research desk: '%s' is already in the newsroom; nothing to submit." % title)
        return 0

    st, res = request(url, key, "profiles?select=id&role=eq.admin&limit=1")
    author_id = res[0]["id"] if isinstance(res, list) and res else ""
    if not author_id:
        print("Research desk: no admin profile found, so there is no byline to attach. Make sure the admin account exists.")
        return 0

    payload = {
        "title": title,
        "dek": dek,
        "body": body,
        "category": args.category,
        "author_id": author_id,
        "author_name": read_author(),
        "status": "submitted",
        "editor_note": NOTE,
        "fee_cents": 0,
        "fee_paid": True,
    }
    st, res = request(url, key, "stories", "POST", payload)
    if st >= 400 and re.search(r"fee_cents|fee_paid", str(res)):
        for k in ("fee_cents", "fee_paid"):
            payload.pop(k, None)
        st, res = request(url, key, "stories", "POST", payload)
    if st in (200, 201, 204):
        print("Research desk: submitted '%s' to the board queue for review." % title)
        return 0
    print("Research desk: submission failed (%s): %s" % (st, str(res)[:300]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
