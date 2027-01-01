#!/usr/bin/env python3
"""Email the daily IronTeal digest to newsletter subscribers.

Reads the subscriber list through the Supabase service role key (the list is
not readable with the public anon key), renders a compact branded digest from
news.json and the latest published stories, and sends it with Resend.

Environment:
  SUPABASE_SERVICE_KEY   service_role key (GitHub secret; never in a file)
  RESEND_API_KEY         Resend API key
  NEWSLETTER_FROM        e.g. "IronTeal Daily <digest@yourdomain.com>"

Without the three settings above the script prints a note and sends nothing.
Sends at most NEWSLETTER_MAX_SENDS (default 100) emails per run. The workflow
stores delivery state in a private GitHub Actions cache; local runs default to
newsletter/last-send.json. Resend idempotency keys make same-day retries safe.
"""

import argparse
import hashlib
import html
import importlib.util
import json
import os
import sys
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path

BASE_URL = os.environ.get("SITE_BASE_URL", "https://kelvinkamauk2-max.github.io/KELVINN").rstrip("/")
MAX_SENDS = int(os.environ.get("NEWSLETTER_MAX_SENDS", "100") or 100)


def load_builder(site):
    path = site / "scripts" / "build-newsletter.py"
    spec = importlib.util.spec_from_file_location("build_newsletter", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def auth_headers(service_key):
    headers = {"apikey": service_key}
    if not service_key.startswith("sb_secret_"):
        headers["Authorization"] = "Bearer " + service_key
    return headers


def fetch_subscribers(url, service_key):
    import httpx

    r = httpx.get(
        url.rstrip("/") + "/rest/v1/newsletter_subscribers",
        params={"select": "id,email,token", "order": "created_at.asc", "limit": "1000"},
        headers=auth_headers(service_key),
        timeout=25,
        trust_env=False,
    )
    r.raise_for_status()
    return r.json() or []


def fetch_interests(url, service_key):
    """Email -> chosen beats for readers who picked interests (migration 14)."""
    try:
        import httpx

        r = httpx.get(
            url.rstrip("/") + "/rest/v1/reader_memberships",
            params={"select": "email,interests", "limit": "2000"},
            headers=auth_headers(service_key),
            timeout=25,
            trust_env=False,
        )
        if r.status_code >= 400:
            print("send-newsletter: reader interests unavailable; sending general digest")
            return {}
        out = {}
        for row in r.json() or []:
            email = (row.get("email") or "").strip().lower()
            beats = [b for b in (row.get("interests") or []) if isinstance(b, str)]
            if email and beats:
                out[email] = beats
        return out
    except Exception as exc:
        print("send-newsletter: reader interests unavailable:", exc)
        return {}


def beats_first(picked, beats, limit=10):
    if not beats:
        return picked[:limit]
    wanted = [i for i in picked if (i.get("category") or "") in beats]
    rest = [i for i in picked if (i.get("category") or "") not in beats]
    return (wanted + rest)[:limit]


def esc(s):
    return html.escape(str(s or ""))


def digest_html(edition_date, intro, picked, stories, unsubscribe_url, sponsor=None, beats=None):
    rows = []
    if sponsor:
        rows.append(
            '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
            'style="margin:22px 0;border:1px solid #e3e3e3;border-left:3px solid #0D9488;background:#f6f8f7">'
            '<tr><td style="padding:14px 16px">'
            '<p style="margin:0 0 6px"><span style="display:inline-block;padding:1px 6px;border:1px solid #ccc;'
            'border-radius:3px;color:#666;font-size:10px;letter-spacing:.12em;text-transform:uppercase">Sponsored'
            + " · " + esc(sponsor["business"]) + "</span></p>"
            + ('<p style="margin:0 0 6px;font-size:14px">' + esc(sponsor["message"]) + "</p>"
               if sponsor.get("message") else "")
            + ('<p style="margin:0"><a href="' + esc(sponsor["link_url"]) + '" '
               'style="color:#0F766E;font-weight:bold">Visit ' + esc(sponsor["business"]) + " →</a></p>"
               if sponsor.get("link_url") else "")
            + "</td></tr></table>"
        )
    if stories:
        rows.append('<h2 style="font-family:Georgia,serif;font-size:18px;border-bottom:1px solid #e3e3e3;'
                    'padding-bottom:6px;margin:28px 0 14px">From our newsroom</h2>')
        for s in stories:
            tag = ""
            if s.get("sponsored"):
                tag = ('<p style="margin:0 0 4px"><span style="display:inline-block;padding:1px 6px;'
                       'border:1px solid #ccc;border-radius:3px;color:#666;font-size:10px;'
                       'letter-spacing:.12em;text-transform:uppercase">Sponsored'
                       + (" · " + esc(s["sponsor_name"]) if s.get("sponsor_name") else "")
                       + "</span></p>")
            cover_html = ""
            if str(s.get("cover_url") or "").startswith(("https://", "http://")):
                cover_html = (
                    '<p style="margin:0 0 10px">'
                    '<a href="' + esc(s["url"]) + '"><img src="' + esc(s["cover_url"]) + '" '
                    'alt="' + esc(s.get("cover_alt") or s.get("title")) + '" width="552" '
                    'style="display:block;width:100%;max-width:552px;height:auto;border:0;border-radius:8px"></a>'
                    '</p>'
                )
            rows.append(
                tag + cover_html + cover_credit_html(s) +
                '<p style="margin:0 0 4px"><a href="' + esc(s["url"]) + '" '
                'style="color:#111;font-family:Georgia,serif;font-size:17px;text-decoration:none">'
                + esc(s["title"]) + "</a></p>"
                '<p style="margin:0 0 14px;color:#888;font-size:12px;letter-spacing:.08em;text-transform:uppercase">'
                "By " + esc(s.get("author_name")) + " · " + esc(s.get("category")) + "</p>"
            )
    if picked:
        rows.append('<h2 style="font-family:Georgia,serif;font-size:18px;border-bottom:1px solid #e3e3e3;'
                    'padding-bottom:6px;margin:28px 0 14px">Today\'s headlines</h2>')
        for i in picked[:10]:
            rows.append(
                '<p style="margin:0 0 4px"><a href="' + esc(i.get("link")) + '" '
                'style="color:#111;font-family:Georgia,serif;font-size:16px;text-decoration:none">'
                + esc(i.get("headline")) + "</a></p>"
                '<p style="margin:0 0 12px;color:#888;font-size:12px">'
                + esc(i.get("outlet")) + " · " + esc(i.get("category")) + "</p>"
            )
    return (
        '<!DOCTYPE html><html><body style="margin:0;background:#f6f8f7;padding:24px 12px">'
        '<div style="max-width:600px;margin:0 auto;background:#fff;border-top:4px solid #0D9488;'
        'padding:28px 26px;font-family:Arial,Helvetica,sans-serif;color:#111;line-height:1.55">'
        '<a href="' + BASE_URL + '/" style="font-family:Georgia,serif;font-size:26px;'
        'font-weight:bold;color:#111;text-decoration:none">Iron<span style="color:#0D9488">Teal</span></a>'
        '<span style="display:inline-block;margin-left:8px;color:#0D9488;font-size:11px;'
        'letter-spacing:.2em;font-weight:bold">DAILY</span>'
        '<p style="margin:6px 0 22px;color:#888;font-size:11px;letter-spacing:.12em;'
        'text-transform:uppercase;font-weight:bold">' + esc(edition_date) + " · World edition</p>"
        '<p style="margin:0 0 10px;font-size:16px;border-left:3px solid #0D9488;padding-left:12px">'
        + esc(intro) + "</p>"
        + ('<p style="margin:0 0 18px;color:#666;font-size:12px">Selected for your beats: '
           + esc(", ".join(beats)) + "</p>" if beats else "")
        + "".join(rows) +
        '<p style="margin:30px 0 0;padding-top:14px;border-top:1px solid #e3e3e3;color:#888;font-size:12px">'
        "IronTeal · Independent journalism · "
        '<a href="' + BASE_URL + '/members.html" style="color:#0F766E">Get a free account</a> · '
        '<a href="' + BASE_URL + '/published.html" style="color:#0F766E">Published stories</a> · '
        '<a href="' + BASE_URL + '/write.html" style="color:#0F766E">Write for us</a> · '
        '<a href="' + BASE_URL + '/advertise.html" style="color:#0F766E">Advertise</a><br>'
        'You subscribed to the IronTeal daily digest. '
        '<a href="' + esc(unsubscribe_url) + '" style="color:#0F766E">Unsubscribe</a>.</p>'
        "</div></body></html>"
    )


def digest_text(edition_date, intro, picked, stories, unsubscribe_url, sponsor=None, beats=None):
    lines = ["IRONTEAL DAILY — " + edition_date, "", intro, ""]
    if beats:
        lines += ["Selected for your beats: " + ", ".join(beats), ""]
    if sponsor:
        lines.append("SPONSORED — " + sponsor["business"])
        if sponsor.get("message"):
            lines.append(sponsor["message"])
        if sponsor.get("link_url"):
            lines.append(sponsor["link_url"])
        lines.append("")
    if stories:
        lines.append("FROM OUR NEWSROOM")
        for s in stories:
            lines += [("[Sponsored] " if s.get("sponsored") else "") + s["title"] + " — " + s["url"],
                      "By " + str(s.get("author_name"))]
            credit = cover_credit_text(s)
            if credit:
                lines.append(credit)
            lines.append("")
    if picked:
        lines.append("TODAY'S HEADLINES")
        for i in picked[:10]:
            lines += [str(i.get("headline")) + " (" + str(i.get("outlet")) + ")", str(i.get("link")), ""]
    lines += ["—", "Published stories: " + BASE_URL + "/published.html",
              "Unsubscribe: " + unsubscribe_url]
    return "\n".join(lines)


def send_resend(api_key, from_addr, to_addr, subject, html_body, text_body, idempotency_key):
    import httpx

    r = httpx.post(
        "https://api.resend.com/emails",
        headers={
            "Authorization": "Bearer " + api_key,
            "Idempotency-Key": idempotency_key,
        },
        json={"from": from_addr, "to": [to_addr], "subject": subject,
              "html": html_body, "text": text_body},
        timeout=30,
        trust_env=False,
    )
    if not r.is_success:
        raise RuntimeError(f"resend {r.status_code}: {r.text[:200]}")
    try:
        data = r.json()
    except ValueError:
        raise RuntimeError("Resend returned success without valid JSON confirmation")
    message_id = data.get("id")
    if not message_id:
        raise RuntimeError("Resend response did not include an email ID")
    return message_id


def newsletter_payload_fingerprint(from_addr, to_addr, subject, html_body, text_body):
    """Hash the exact message payload so retries reuse keys only for identical mail."""
    payload = json.dumps(
        {
            "from": from_addr,
            "to": [to_addr],
            "subject": subject,
            "html": html_body,
            "text": text_body,
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:32]


def newsletter_idempotency_key(edition_date, subscriber, payload_fingerprint):
    """Stable for an identical edition and message; changes when the body changes."""
    identity = str(subscriber.get("id") or subscriber.get("email") or "").strip().lower()
    if not identity:
        raise ValueError("Subscriber has no stable ID or email for idempotent delivery")
    if not payload_fingerprint:
        raise ValueError("A message payload fingerprint is required for idempotent delivery")
    subscriber_digest = hashlib.sha256(identity.encode("utf-8")).hexdigest()[:32]
    return f"iron-daily-newsletter:{edition_date}:{subscriber_digest}:{payload_fingerprint}"


def build_newsletter_story(nl, site, story, cover_manifest):
    """Build one newsletter story and preserve the cover's verified attribution."""
    cover_url, cover_alt, cover_entry = nl.story_cover(site, story, cover_manifest)
    entry = cover_entry if isinstance(cover_entry, dict) else {}
    return {
        "url": f"{BASE_URL}/stories/{story['id']}.html",
        "title": story.get("title"),
        "author_name": story.get("author_name"),
        "category": story.get("category"),
        "sponsored": bool(story.get("sponsored")),
        "sponsor_name": story.get("sponsor_name") or "",
        "cover_url": cover_url,
        "cover_alt": cover_alt,
        "cover_creator": entry.get("creator") or story.get("cover_creator") or "",
        "cover_license": entry.get("license") or story.get("cover_license") or "",
        "cover_source_url": entry.get("landing") or story.get("cover_source_url") or "",
        "cover_license_url": entry.get("license_url") or story.get("cover_license_url") or "",
    }


def cover_credit_html(story):
    """Render escaped, source-linked cover attribution in HTML newsletters."""
    parts = []
    creator = str(story.get("cover_creator") or "").strip()
    license_name = str(story.get("cover_license") or "").strip()
    source_url = str(story.get("cover_source_url") or "").strip()
    license_url = str(story.get("cover_license_url") or "").strip()
    if creator:
        label = esc(creator)
        if source_url.startswith(("https://", "http://")):
            label = '<a href="' + esc(source_url) + '" style="color:#888">' + label + "</a>"
        parts.append(label)
    if license_name:
        label = esc(license_name)
        if license_url.startswith(("https://", "http://")):
            label = '<a href="' + esc(license_url) + '" style="color:#888">' + label + "</a>"
        parts.append(label)
    if not parts:
        return ""
    return '<p style="margin:-5px 0 12px;color:#888;font-size:10px">Photo credit: ' + " · ".join(parts) + "</p>"


def cover_credit_text(story):
    """Return plain-text attribution and source links for newsletter readers."""
    parts = []
    creator = str(story.get("cover_creator") or "").strip()
    license_name = str(story.get("cover_license") or "").strip()
    source_url = str(story.get("cover_source_url") or "").strip()
    license_url = str(story.get("cover_license_url") or "").strip()
    if creator:
        parts.append("Photo: " + creator)
    if license_name:
        parts.append(license_name)
    if source_url.startswith(("https://", "http://")):
        parts.append(source_url)
    if license_url.startswith(("https://", "http://")):
        parts.append(license_url)
    return " · ".join(parts)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site-dir", default=str(Path(__file__).resolve().parent.parent))
    parser.add_argument("--force", action="store_true", help="send even if already sent today")
    args = parser.parse_args()
    site = Path(args.site_dir).resolve()

    service_key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    api_key = os.environ.get("RESEND_API_KEY", "").strip()
    from_addr = os.environ.get("NEWSLETTER_FROM", "").strip()
    if not (service_key and api_key and from_addr):
        print("send-newsletter: required credentials/config missing; nothing sent")
        return 1

    nl = load_builder(site)
    url, anon = nl.read_supabase_config(site)
    if not url:
        print("send-newsletter: supabase-config.js is missing the project URL")
        return 1

    today = datetime.now(ZoneInfo('Africa/Nairobi')).date().isoformat()
    state_path = Path(
        os.environ.get("NEWSLETTER_STATE_FILE") or (site / "newsletter" / "last-send.json")
    ).resolve()
    if state_path.exists() and not args.force:
        try:
            state = json.loads(state_path.read_text(encoding="utf-8"))
        except ValueError:
            state = {}
        if state.get("date") == today and (
            state.get("complete") is True
            or (state.get("sent", 0) > 0 and state.get("failed", 0) == 0)
        ):
            print(f"send-newsletter: digest already completed {today} ({state.get('sent', 0)} emails)")
            return 0
        if state.get("date") == today and state.get("failed", 0) > 0:
            print("send-newsletter: retrying incomplete deliveries with Resend idempotency keys")

    try:
        subscribers = fetch_subscribers(url, service_key)
    except Exception as exc:
        print("send-newsletter: could not load subscribers:", exc)
        return 1
    if not subscribers:
        state_path.parent.mkdir(parents=True, exist_ok=True)
        state_path.write_text(json.dumps(
            {"date": today, "sent": 0, "failed": 0, "total": 0,
             "attempted": 0, "deferred": 0, "complete": True}, indent=1),
            encoding="utf-8")
        print("send-newsletter: no subscribers yet; nothing sent")
        return 0

    news = []
    news_path = site / "news.json"
    if news_path.exists():
        try:
            news = json.loads(news_path.read_text(encoding="utf-8"))
        except ValueError:
            news = []
    picked = nl.pick_headlines(news.get("items", [])) if isinstance(news, dict) else []
    raw_stories = nl.fetch_published(url, anon)
    cover_manifest = nl.load_cover_manifest(site)
    stories = []
    for s in raw_stories:
        stories.append(build_newsletter_story(nl, site, s, cover_manifest))
    intro = nl.fallback_intro(picked, stories)
    sponsor = nl.fetch_sponsor(url, anon)
    beats_map = fetch_interests(url, service_key)
    edition_day = datetime.now(ZoneInfo("Africa/Nairobi")).date()
    subject = "IronTeal Daily — " + edition_day.strftime("%d %B %Y")
    edition = edition_day.strftime("%d %B %Y")

    sent, failed, personal = 0, 0, 0
    resend_ids = []
    for sub in subscribers[:MAX_SENDS]:
        unsub = f"{BASE_URL}/unsubscribe.html?id={sub['id']}&t={sub['token']}"
        beats = beats_map.get((sub.get("email") or "").strip().lower()) or []
        issue = beats_first(picked, beats)
        if beats:
            personal += 1
        body_html = digest_html(edition, intro, issue, stories, unsub, sponsor, beats)
        body_text = digest_text(edition, intro, issue, stories, unsub, sponsor, beats)
        try:
            message_id = send_resend(
                api_key, from_addr, sub["email"], subject, body_html, body_text,
                newsletter_idempotency_key(
                    today,
                    sub,
                    newsletter_payload_fingerprint(from_addr, sub["email"], subject, body_html, body_text),
                ),
            )
            resend_ids.append(message_id)
            sent += 1
            print("send-newsletter: Resend accepted %s (id: %s)" % (sub["email"], message_id))
        except Exception as exc:
            failed += 1
            print(f"send-newsletter: failed for {sub['email']}: {exc}")

    state_path.parent.mkdir(parents=True, exist_ok=True)
    attempted = min(len(subscribers), MAX_SENDS)
    state_path.write_text(json.dumps(
        {"date": today, "sent": sent, "failed": failed, "total": len(subscribers),
         "attempted": attempted, "deferred": max(0, len(subscribers) - attempted),
         "complete": failed == 0}, indent=1),
        encoding="utf-8")
    print(f"send-newsletter: Resend accepted {sent}, {failed} failed, {len(subscribers)} subscribers "
          f"({personal} personalised by beats)")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
