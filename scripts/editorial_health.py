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
from pathlib import Path
from urllib.parse import urlparse


def read_json(path):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        return value, None
    except (OSError, ValueError) as exc:
        return None, str(exc)


def valid_http_url(value):
    parsed = urlparse(str(value or ""))
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def build_report(root):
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

    covers, cover_error = read_json(root / "covers.json")
    if cover_error or not isinstance(covers, dict):
        checks.append(("Cover attribution", "WARN", "covers.json unavailable or invalid"))
        covers = {}
    else:
        incomplete = []
        for key, cover in covers.items():
            if not isinstance(cover, dict) or not all(
                str(cover.get(field, "")).strip()
                for field in ("url", "creator", "license", "landing", "provider")
            ):
                incomplete.append(key)
        checks.append(("Cover attribution", "PASS" if not incomplete else "WARN",
                       f"{len(incomplete)} of {len(covers)} manifest entries incomplete"))
        metrics["cover_manifest_entries"] = len(covers)
        metrics["incomplete_cover_attributions"] = len(incomplete)

    failed = sum(status == "FAIL" for _, status, _ in checks)
    warnings = sum(status == "WARN" for _, status, _ in checks)
    status = "ATTENTION" if failed else ("WATCH" if warnings else "HEALTHY")
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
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
