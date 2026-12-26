#!/usr/bin/env python3
"""Build a read-only editorial health report from the checked-out IronTeal bundle.

No network calls, database access, secret access, or production writes are performed.
"""
import argparse
import html
import json
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlparse


def read_json(path):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        return value, None
    except (OSError, ValueError) as exc:
        return None, str(exc)


def valid_http_url(value):
    parsed = urlparse(str(value or ""))
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


class StoryImageParser(HTMLParser):
    """Collect image sources from generated story pages without executing scripts."""

    def __init__(self):
        super().__init__()
        self.sources = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "img":
            source = dict(attrs).get("src")
            if source:
                self.sources.append(source)


def local_reference_error(root, source_file, value):
    raw = html.unescape(str(value or "")).strip()
    parsed = urlparse(raw)
    if not parsed.path or parsed.scheme or parsed.netloc:
        return None
    if re.match(r"^(?:mailto|tel|data|javascript|blob):", raw, re.I):
        return None
    path = unquote(parsed.path)
    target = (root / path.lstrip("/")) if path.startswith("/") else (source_file.parent / path)
    target = target.resolve()
    try:
        target.relative_to(root.resolve())
    except ValueError:
        return "path escapes site root"
    if not target.is_file():
        return "local image file is missing"
    return None


def build_report(root, now=None):
    now_utc = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    local_today = now_utc.astimezone(ZoneInfo("Africa/Nairobi")).date()
    checks = []
    metrics = {}
    issues = []

    news, error = read_json(root / "news.json")
    if error or not isinstance(news, dict) or not isinstance(news.get("items"), list):
        checks.append(("Headline feed", "FAIL", "news.json is missing or invalid"))
        headlines = []
    else:
        headlines = news["items"]
        checks.append(("Headline feed", "PASS", f"{len(headlines)} headline records parsed"))
    metrics["headlines"] = len(headlines)

    updated_raw = news.get("updated") if isinstance(news, dict) else None
    try:
        updated_at = datetime.fromisoformat(str(updated_raw).replace("Z", "+00:00"))
        if updated_at.tzinfo is None:
            updated_at = updated_at.replace(tzinfo=timezone.utc)
        age_hours = (now_utc - updated_at.astimezone(timezone.utc)).total_seconds() / 3600
        metrics["headline_feed_updated_at"] = updated_at.isoformat()
        metrics["headline_feed_age_hours"] = round(age_hours, 1)
        if age_hours < -0.25:
            checks.append(("Headline feed freshness", "WARN", "news.json timestamp is in the future"))
        elif age_hours > 26:
            checks.append(("Headline feed freshness", "WARN",
                           f"Headline feed is {round(age_hours, 1)} hours old (limit: 26 hours)"))
        else:
            checks.append(("Headline feed freshness", "PASS",
                           f"Updated {round(max(age_hours, 0), 1)} hours ago"))
    except (TypeError, ValueError):
        metrics["headline_feed_updated_at"] = None
        metrics["headline_feed_age_hours"] = None
        checks.append(("Headline feed freshness", "WARN", "news.json has no valid updated timestamp"))

    edition_path = root / "newsletter" / (local_today.isoformat() + ".html")
    edition_bytes = edition_path.stat().st_size if edition_path.is_file() else 0
    metrics["daily_newsletter_edition"] = local_today.isoformat()
    metrics["daily_newsletter_bytes"] = edition_bytes
    if edition_bytes > 0:
        checks.append(("Daily newsletter edition", "PASS",
                       f"{local_today.isoformat()} edition exists ({edition_bytes} bytes)"))
    else:
        checks.append(("Daily newsletter edition", "WARN",
                       f"{local_today.isoformat()} edition is missing or empty"))

    seen = set()
    duplicate_count = 0
    invalid_links = 0
    missing_summaries = 0
    for item in headlines:
        if not isinstance(item, dict):
            invalid_links += 1
            continue
        headline = str(item.get("headline", "")).strip()
        link = str(item.get("link", "")).strip()
        key = re.sub(r"\W+", " ", headline.lower()).strip()
        if not headline or not valid_http_url(link):
            invalid_links += 1
        if key and key in seen:
            duplicate_count += 1
        seen.add(key)
        if not str(item.get("summary", "")).strip():
            missing_summaries += 1
    metrics.update({"duplicate_headlines": duplicate_count,
                    "invalid_headline_links": invalid_links,
                    "missing_summaries": missing_summaries})
    checks.append(("Headline uniqueness", "PASS" if duplicate_count == 0 else "WARN",
                   f"{duplicate_count} duplicate headline(s)"))
    checks.append(("Headline source links", "PASS" if invalid_links == 0 else "FAIL",
                   f"{invalid_links} record(s) missing a headline or valid HTTP(S) link"))
    checks.append(("Headline summaries", "PASS" if missing_summaries == 0 else "WARN",
                   f"{missing_summaries} record(s) have no summary"))

    report = news.get("report", {}) if isinstance(news, dict) else {}
    feeds_ok = report.get("feeds_ok")
    feeds_failed = report.get("feeds_failed", [])
    metrics["feeds_ok"] = feeds_ok if isinstance(feeds_ok, int) else None
    metrics["feeds_failed"] = len(feeds_failed) if isinstance(feeds_failed, list) else 0
    checks.append(("Source feeds", "WARN" if metrics["feeds_failed"] else "PASS",
                   f"{feeds_ok if feeds_ok is not None else 'Unknown'} successful; "
                   f"{metrics['feeds_failed']} failed feed(s) in latest fetch report"))

    rss_ids = []
    try:
        rss = ET.parse(root / "feed.xml")
        for item in rss.findall("./channel/item"):
            link = item.findtext("link", default="").strip()
            match = re.search(r"/stories/([A-Za-z0-9_-]+)\.html$", urlparse(link).path)
            if not item.findtext("title", default="").strip() or not match:
                issues.append("RSS entry is missing a title or valid story URL")
                continue
            rss_ids.append(match.group(1))
        checks.append(("Published RSS", "PASS", f"{len(rss_ids)} story entries parsed"))
    except (OSError, ET.ParseError) as exc:
        checks.append(("Published RSS", "FAIL", f"feed.xml unavailable or invalid: {exc}"))
    duplicates = len(rss_ids) - len(set(rss_ids))
    missing_pages = [sid for sid in set(rss_ids)
                     if not (root / "stories" / (sid + ".html")).is_file()]
    metrics.update({"published_rss_stories": len(rss_ids),
                    "duplicate_rss_stories": duplicates,
                    "missing_story_pages": len(missing_pages)})
    checks.append(("RSS uniqueness", "PASS" if duplicates == 0 else "FAIL",
                   f"{duplicates} duplicate story ID(s)"))
    checks.append(("Published story pages", "PASS" if not missing_pages else "FAIL",
                   f"{len(missing_pages)} RSS-linked page(s) missing locally"))

    broken_story_images = []
    for story_id in set(rss_ids):
        story_path = root / "stories" / (story_id + ".html")
        if not story_path.is_file():
            continue
        parser = StoryImageParser()
        try:
            parser.feed(story_path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            broken_story_images.append(f"{story_id}: could not parse story HTML ({exc})")
            continue
        for source in parser.sources:
            error = local_reference_error(root, story_path, source)
            if error:
                broken_story_images.append(f"{story_id}: {source} ({error})")
    metrics["broken_story_images"] = len(broken_story_images)
    checks.append(("Published story images", "PASS" if not broken_story_images else "FAIL",
                   f"{len(broken_story_images)} broken local image reference(s)"))
    issues.extend(broken_story_images)

    covers, cover_error = read_json(root / "covers.json")
    if cover_error or not isinstance(covers, dict):
        checks.append(("Cover attribution", "WARN", "covers.json unavailable or invalid"))
        covers = {}
    else:
        incomplete = []
        missing_cover_files = []
        for key, cover in covers.items():
            if (
                not isinstance(cover, dict)
                or not valid_http_url(cover.get("url"))
                or not all(
                    str(cover.get(field, "")).strip()
                    for field in ("creator", "license", "landing", "provider")
                )
            ):
                incomplete.append(key)
            if isinstance(cover, dict) and cover.get("file"):
                local_file = (root / str(cover["file"])).resolve()
                try:
                    local_file.relative_to(root.resolve())
                    if not local_file.is_file() or local_file.stat().st_size == 0:
                        missing_cover_files.append(key)
                except ValueError:
                    missing_cover_files.append(key)
        checks.append(("Cover attribution", "PASS" if not incomplete else "WARN",
                       f"{len(incomplete)} of {len(covers)} manifest entries incomplete"))
        metrics["cover_manifest_entries"] = len(covers)
        metrics["incomplete_cover_attributions"] = len(incomplete)
        metrics["missing_cover_files"] = len(missing_cover_files)
        checks.append(("Local cover files", "PASS" if not missing_cover_files else "FAIL",
                       f"{len(missing_cover_files)} manifest-backed local image file(s) missing or unsafe"))
        if missing_cover_files:
            issues.extend(f"{key}: manifest image file missing or unsafe" for key in missing_cover_files)

    published_without_cover = []
    for story_id in set(rss_ids):
        key = "story-" + story_id
        entry = covers.get(key, {}) if isinstance(covers, dict) else {}
        local_cover = root / "covers" / (key + ".jpg")
        thumbnail = root / "thumbs" / (story_id + ".png")
        if not (isinstance(entry, dict) and entry.get("url")) and not local_cover.is_file() and not thumbnail.is_file():
            published_without_cover.append(story_id)
    metrics["published_stories_without_cover"] = len(published_without_cover)
    checks.append(("Published story cover coverage", "PASS" if not published_without_cover else "WARN",
                   f"{len(published_without_cover)} story/stories rely on the branded fallback image"))

    failed = sum(status == "FAIL" for _, status, _ in checks)
    warnings = sum(status == "WARN" for _, status, _ in checks)
    status = "ATTENTION" if failed else ("WATCH" if warnings else "HEALTHY")
    return {
        "generated_at": now_utc.isoformat(),
        "overall": status,
        "metrics": metrics,
        "checks": checks,
        "issues": issues,
    }


def render(report):
    rows = "".join(
        "<tr><td>{}</td><td class='{}'>{}</td><td>{}</td></tr>".format(
            html.escape(name), status.lower(), status, html.escape(detail)
        )
        for name, status, detail in report["checks"]
    )
    cards = "".join(
        "<article><strong>{}</strong><span>{}</span></article>".format(
            html.escape(str(value if value is not None else "—")),
            html.escape(key.replace("_", " ").title()),
        )
        for key, value in report["metrics"].items()
    )
    template = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>IronTeal Editorial Health</title>
<style>
:root{color-scheme:dark;--bg:#071a18;--panel:#102824;--line:#285047;--text:#edf7f3;--muted:#a8c1b9}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}
main{max-width:1100px;margin:auto;padding:32px 20px}header{border-bottom:1px solid var(--line);padding-bottom:20px}
h1{margin:0;font-size:clamp(28px,5vw,42px)}p,.muted{color:var(--muted)}
.status{display:inline-block;padding:5px 12px;border:1px solid var(--line);border-radius:30px;font-weight:700}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px;margin:24px 0}
article,section{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px}
article strong,article span{display:block}article strong{font-size:25px}article span{color:var(--muted);font-size:13px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:12px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted)}.pass{color:#7ee0a6}.warn{color:#ffd37b}.fail{color:#ff8585}
footer{margin-top:22px;color:var(--muted);font-size:13px}
@media(max-width:600px){main{padding:22px 12px}td,th{padding:9px 6px;font-size:14px}}
</style></head><body><main><header><p>IRONTEAL · NEWSROOM OPERATIONS</p>
<h1>Editorial health</h1><p>Read-only snapshot of the checked-out publishing bundle.</p>
<span class="status">{overall}</span><p>Generated {generated_at}</p></header>
<div class="cards">{cards}</div><section><h2>Checks</h2>
<table><thead><tr><th>Area</th><th>Status</th><th>Finding</th></tr></thead><tbody>{rows}</tbody></table>
</section><footer>This report is diagnostic only. It does not query or modify Supabase, send email, publish stories, or deploy the website.</footer>
</main></body></html>"""
    return (template.replace("{overall}", html.escape(report["overall"]))
            .replace("{generated_at}", html.escape(report["generated_at"]))
            .replace("{cards}", cards).replace("{rows}", rows))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site-dir", default=".")
    parser.add_argument("--output-dir", default="editorial-health-report")
    args = parser.parse_args()
    root = Path(args.site_dir).resolve()
    output = Path(args.output_dir)
    output.mkdir(parents=True, exist_ok=True)
    report = build_report(root)
    (output / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (output / "index.html").write_text(render(report), encoding="utf-8")
    print("Editorial health: {}".format(report["overall"]))
    print("Report written to {}".format(output.resolve()))


if __name__ == "__main__":
    main()
