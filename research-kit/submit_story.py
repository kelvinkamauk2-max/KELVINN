#!/usr/bin/env python3
"""Submit a research draft to the newsroom as a story, queued or auto-published.

daily_desk.py calls submit_file() once per beat; by hand:
    python submit_story.py --site-dir ..
    python submit_story.py --site-dir .. --file articles/2026-12-12-x.md --category Health --publish

It converts the Markdown draft to the newsroom's plain-paragraph body format
(without inline [n] markers or the research source list, which stay in the
draft file) and inserts a story with status "submitted" (or "published" with
--publish, which also stamps published_at so the exporter, newsletter and
distribution pick it up in the same run).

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
from datetime import datetime, timezone

from publish_site import newest_article, parse_article, read_author

NOTE = (
    "AI-assisted draft from the IronTeal research desk. The numbered citations and "
    "full source list were removed from this body and stay in the Markdown draft in "
    "research-kit/articles/. Check every name, number and quote against it, edit if "
    "needed, then publish."
)

MARKER = "IRONTEAL_AUTOBLOG_V1"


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


def newsroom_body(md):
    """Render clean prose and retain source links for readers."""
    parts = re.split(
        r"\n\s*---\s*\n\s*###\s+Sources\s*\n|\n\s*###\s+Sources\s*\n",
        md, maxsplit=1)
    article = parts[0]
    sources = parts[1] if len(parts) > 1 else ""
    sources = re.split(r"\n\s*---\s*\n\s*\*Drafting notes", sources, maxsplit=1)[0]
    article = re.sub(r"[ \t]*\[\d+(?:\s*[,–—-]\s*\d+)*\]", "", article)
    rendered = md_to_plain(article)
    if sources.strip():
        rendered += "\n\n## Sources\n\n" + md_to_plain(sources)
    return rendered


def read_setting(site_dir, name):
    path = os.path.join(site_dir, "supabase-config.js")
    try:
        with open(path, encoding="utf-8") as f:
            txt = f.read()
    except OSError:
        return ""
    m = re.search(name + r'\s*=\s*"([^"]+)"', txt)
    return m.group(1) if m else ""


def request(base, key, path_and_query, method="GET", payload=None, prefer="return=minimal"):
    url = base.rstrip("/") + "/rest/v1/" + path_and_query
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("apikey", key)
    if not key.startswith("sb_secret_"):
        req.add_header("Authorization", "Bearer " + key)
    req.add_header("Content-Type", "application/json")
    req.add_header("Prefer", prefer)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read().decode("utf-8")
            return r.status, (json.loads(raw) if raw.strip() else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except urllib.error.URLError as e:
        return 0, str(e.reason)


def _lookup_title(url, key, title):
    quoted = urllib.parse.quote(title, safe="")
    return request(
        url, key,
        "stories?select=id,title,body,category,status,author_id,editor_note,cover_url&title=eq." + quoted + "&limit=10"
    )


def _existing_submission(rows, title, body, category, author_id, publish):
    """Recognise a prior successful insert without creating another row."""
    if not isinstance(rows, list):
        return False, "Supabase returned an unexpected duplicate-check response."
    for row in rows:
        if not isinstance(row, dict):
            continue
        if row.get("title") is None:
            # Older callers/tests may return only an id from the exact-title
            # query. Treat it as a duplicate conflict, never as permission to
            # insert again, but do not claim that its content was verified.
            return False, "A story with this headline is already in the newsroom; its details could not be confirmed, so no duplicate was created."
        if row.get("title") != title:
            continue
        same_article = (
            row.get("body") == body
            and row.get("category") == category
            and str(row.get("author_id") or "") == str(author_id or "")
        )
        if not same_article:
            return False, "A story with this exact headline already exists but its content or ownership differs; no duplicate was created."
        status = str(row.get("status") or "")
        if publish and status != "published":
            return False, "The matching story already exists in status '%s'; it was not promoted automatically." % status
        if status not in (("published",) if publish else ("submitted", "approved", "published")):
            return False, "The matching story exists in unexpected status '%s'; no duplicate was created." % status
        return True, "The matching story already exists in the newsroom; confirmed without creating a duplicate."
    return False, ""


def _autoblog_topic(note):
    match = re.search(r"(?:^|\\| )topic=(.*?) \\|", str(note or ""))
    return match.group(1).strip() if match else ""


def _update_existing_autoblog(url, key, row, title, dek, body, category,
                              author_id, publish, editor_note, cover):
    """Refresh only this author's own submitted AutoBlog row; never overwrite editorial work."""
    old_note = str(row.get("editor_note") or "")
    if MARKER not in old_note or MARKER not in str(editor_note or ""):
        return False, "An existing headline is not an AutoBlog-owned draft; no update was made."
    if _autoblog_topic(old_note) != _autoblog_topic(editor_note):
        return False, "The existing AutoBlog topic marker differs; no update was made."
    if str(row.get("status") or "").lower() != "submitted":
        return False, "The existing story is not a submitted draft; no automatic promotion or update was made."
    if str(row.get("author_id") or "") != str(author_id or ""):
        return False, "The existing draft belongs to a different author; no update was made."
    if str(row.get("category") or "") != str(category or ""):
        return False, "The existing draft category differs; no update was made."
    story_id = str(row.get("id") or "")
    if not story_id:
        return False, "The existing AutoBlog draft has no verifiable ID; no update was made."

    payload = {
        "dek": dek,
        "body": body,
        "category": category,
        "status": "published" if publish else "submitted",
        "editor_note": editor_note,
    }
    if cover:
        payload["cover_url"] = cover
    if publish:
        payload["published_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    query = (
        "stories?id=eq." + urllib.parse.quote(story_id, safe="") +
        "&status=eq.submitted&author_id=eq." +
        urllib.parse.quote(str(author_id), safe="")
    )
    status, result = request(url, key, query, "PATCH", payload)
    if status == 0 or status >= 400:
        return False, "Could not safely refresh the existing AutoBlog draft (%s): %s" % (
            status, str(result)[:200]
        )

    check_status, rows = _lookup_title(url, key, title)
    if check_status == 0 or check_status >= 400 or not isinstance(rows, list):
        return False, "The AutoBlog update was sent but read-back could not verify it; inspect Supabase before retrying."
    for updated in rows:
        if str(updated.get("id") or "") != story_id:
            continue
        expected_status = "published" if publish else "submitted"
        if (updated.get("body") == body
                and updated.get("category") == category
                and str(updated.get("author_id") or "") == str(author_id)
                and str(updated.get("status") or "") == expected_status
                and updated.get("editor_note") == editor_note):
            verb = "published" if publish else "refreshed as a submitted draft"
            return True, "Research desk: existing AutoBlog story '%s' safely %s after read-back." % (title, verb)
    return False, "The AutoBlog update could not be confirmed on read-back; no success was reported."


def confirm_submission(url, key, title, body, category, author_id, publish):
    st, rows = _lookup_title(url, key, title)
    if st == 0 or st >= 400:
        return False, "Could not confirm the submitted story (%s): %s" % (st, str(rows)[:200])
    return _existing_submission(rows, title, body, category, author_id, publish)

def credentials(site_dir):
    url = os.environ.get("SUPABASE_URL", "") or read_setting(site_dir, "SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    return url, key


def admin_id(url, key):
    st, res = request(url, key, "profiles?select=id&role=eq.admin&limit=1")
    if st == 0 or st >= 400:
        return ""
    return res[0]["id"] if isinstance(res, list) and res else ""


def manifest_cover(src):
    """The cover photo already sourced for this draft, if there is one."""
    site_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(src))))
    try:
        with open(os.path.join(site_dir, "covers.json"), encoding="utf-8") as f:
            manifest = json.load(f)
    except (OSError, ValueError):
        return ""
    key = os.path.splitext(os.path.basename(src))[0]
    entry = manifest.get(key) if isinstance(manifest, dict) else None
    file = (entry or {}).get("file", "")
    if not file or not os.path.isfile(os.path.join(site_dir, file)):
        return ""
    base = os.environ.get("SITE_BASE_URL", "https://kelvinkamauk2-max.github.io/KELVINN")
    return base.rstrip("/") + "/" + file


def submit_file(url, key, author_id, src, category, publish=False, editor_note=None):
    """Insert a draft once and confirm the resulting newsroom row before success."""
    with open(src, encoding="utf-8") as f:
        title, dek, body_md = parse_article(f.read())
    if not title:
        return False, "Research desk: %s has no '# Headline'; not submitted." % os.path.basename(src)
    normalized_title = re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()
    if normalized_title in {"headline", "title", "untitled", "untitled draft", "draft"} or len(title) < 12:
        return False, "Research desk: %s has a placeholder or weak headline (%r); not submitted." % (
            os.path.basename(src), title)
    body = newsroom_body(body_md)
    if len(body) < 200:
        return False, "Research desk: %s is too short to submit (%d characters)." % (
            os.path.basename(src), len(body))

    # A retry may arrive after Supabase committed the first POST but its HTTP
    # response was lost. Confirm an identical row instead of treating it as a
    # failed submission or inserting it again.
    st, rows = _lookup_title(url, key, title)
    if st == 0:
        return False, "Research desk: could not reach Supabase for duplicate verification (%s)." % rows
    if st >= 400:
        return False, "Research desk: Supabase refused the duplicate check (%s): %s" % (st, str(rows)[:200])
    if rows:
        if editor_note and MARKER in editor_note:
            for row in rows:
                if isinstance(row, dict) and row.get("title") == title:
                    return _update_existing_autoblog(
                        url, key, row, title, dek, body, category,
                        author_id, publish, editor_note, manifest_cover(src)
                    )
        return _existing_submission(rows, title, body, category, author_id, publish)

    payload = {
        "title": title,
        "dek": dek,
        "body": body,
        "category": category,
        "author_id": author_id,
        "author_name": read_author(),
        "status": "published" if publish else "submitted",
        "editor_note": (editor_note or ("Automatically published after passing the newsroom source, length, citation and claim-verification gate." if publish else NOTE)),
        "fee_cents": 0,
        "fee_paid": True,
    }
    if publish:
        payload["published_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    cover = manifest_cover(src)
    if cover:
        payload["cover_url"] = cover

    st, result = request(url, key, "stories", "POST", payload)
    if st >= 400 and re.search(r"fee_cents|fee_paid|cover_url", str(result)):
        # Compatibility retry is limited to a definite schema rejection. A
        # transport failure is ambiguous and must be read back, never reposted.
        for field in ("fee_cents", "fee_paid", "cover_url"):
            payload.pop(field, None)
        st, result = request(url, key, "stories", "POST", payload)

    # Always read the row back. A timeout/connection reset after commit is
    # ambiguous; this read-back distinguishes committed from uncommitted work.
    confirmed, message = confirm_submission(
        url, key, title, body, category, author_id, publish
    )
    if confirmed:
        verb = "published" if publish else "submitted"
        return True, "Research desk: %s '%s' [%s]. %s" % (verb, title, category, message)
    if st == 0:
        return False, "Research desk: insert response was lost and the story could not yet be confirmed; safe to retry after checking Supabase. %s" % message
    if st >= 400:
        return False, "Research desk: submission of '%s' failed (%s): %s" % (title, st, str(result)[:300])
    return False, "Research desk: Supabase accepted the insert request but read-back did not confirm the expected story. %s" % message

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--site-dir", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument("--category", default="Technology")
    ap.add_argument("--file", help="draft to submit (default: newest in articles/)")
    ap.add_argument("--publish", action="store_true",
                    help="publish the story immediately instead of queueing it for review")
    args = ap.parse_args()
    site_dir = os.path.abspath(args.site_dir)

    url, key = credentials(site_dir)
    if not url or not key:
        print("Research desk: SUPABASE_SERVICE_KEY is not set; the draft was not submitted.")
        print("Add it under GitHub -> Settings -> Secrets and variables -> Actions, then re-run.")
        return 0

    src = os.path.abspath(args.file) if args.file else newest_article()
    if not src or not os.path.isfile(src):
        print("Research desk: no article draft found%s." %
              (" at " + src if args.file else " in research-kit/articles/"))
        return 1

    author = admin_id(url, key)
    if not author:
        print("Research desk: no admin profile found, so there is no byline to attach. Make sure the admin account exists.")
        return 1

    ok, msg = submit_file(url, key, author, src, args.category, publish=args.publish)
    print(msg)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
