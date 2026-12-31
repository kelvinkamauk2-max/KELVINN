#!/usr/bin/env python3
"""Read-only audit of cover images attached to published and approved stories.

This script only issues GET requests. It never writes to Supabase or changes
stories, manifests, publishing state, schedules, or generated pages.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.request import Request, urlopen

USER_AGENT = "IronTeal-Published-Cover-Audit/1.0"


def project_url(site_dir: Path) -> str:
    configured = os.environ.get("SUPABASE_URL", "").strip()
    if configured:
        return configured.rstrip("/")
    config = site_dir / "supabase-config.js"
    try:
        content = config.read_text(encoding="utf-8")
    except OSError as exc:
        raise RuntimeError("SUPABASE_URL is unset and supabase-config.js is unavailable") from exc
    match = re.search(r'SUPABASE_URL\s*=\s*"([^"]+)"', content)
    if not match:
        raise RuntimeError("Could not find SUPABASE_URL in supabase-config.js")
    return match.group(1).rstrip("/")


def auth_headers(key: str) -> dict[str, str]:
    headers = {"apikey": key}
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = "Bearer " + key
    return headers


def fetch_stories(base_url: str, key: str, page_size: int = 500) -> list[dict]:
    """Read all published and approved stories using bounded REST pagination."""
    rows: list[dict] = []
    endpoint = base_url.rstrip("/") + "/rest/v1/stories"
    params = urlencode({
        "select": "id,title,status,cover_url,published_at",
        "status": "in.(published,approved)",
        "order": "published_at.desc",
    })
    offset = 0
    while True:
        request = Request(
            endpoint + "?" + params,
            headers={
                **auth_headers(key),
                "Accept": "application/json",
                "Range": f"{offset}-{offset + page_size - 1}",
                "Prefer": "count=exact",
                "User-Agent": USER_AGENT,
            },
            method="GET",
        )
        with urlopen(request, timeout=25) as response:
            page = json.loads(response.read().decode("utf-8"))
        if not isinstance(page, list):
            raise RuntimeError("Supabase stories endpoint returned a non-list response")
        rows.extend(row for row in page if isinstance(row, dict))
        if len(page) < page_size:
            break
        offset += page_size
    return rows


def resolve_cover_url(value: str, site_base_url: str) -> str:
    value = str(value or "").strip()
    if not value:
        return ""
    if value.startswith("//"):
        return "https:" + value
    if value.startswith(("http://", "https://")):
        return value
    return urljoin(site_base_url.rstrip("/") + "/", value.lstrip("/"))


def check_image(url: str, timeout: float = 20) -> tuple[str, str]:
    """Check the HTTP response and image content type using a tiny ranged GET."""
    parsed = urlsplit(url)
    if parsed.scheme != "https" or not parsed.netloc:
        return "invalid_url", "Cover URL must be an absolute HTTPS URL"
    request = Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
            "Range": "bytes=0-15",
            "Cache-Control": "no-cache",
        },
        method="GET",
    )
    try:
        with urlopen(request, timeout=timeout) as response:
            status = getattr(response, "status", None)
            if status is None:
                status = response.getcode()
            content_type = response.headers.get("Content-Type", "").split(";", 1)[0].lower()
            response.read(16)
            if not 200 <= status < 300:
                return "http_error", f"HTTP {status}"
            if not content_type.startswith("image/"):
                return "not_image", f"Content-Type {content_type or '(missing)'}"
            return "ok", f"HTTP {status}; {content_type}"
    except HTTPError as exc:
        return "http_error", f"HTTP {exc.code}"
    except (URLError, TimeoutError, OSError) as exc:
        return "network_error", str(exc)[:300]


def audit(rows: list[dict], site_base_url: str) -> list[dict]:
    report = []
    for story in rows:
        raw = str(story.get("cover_url") or "").strip()
        resolved = resolve_cover_url(raw, site_base_url)
        if not resolved:
            result, detail = "missing", "cover_url is empty"
        else:
            result, detail = check_image(resolved)
        report.append({
            "id": story.get("id", ""),
            "title": story.get("title", ""),
            "status": story.get("status", ""),
            "cover_url": raw,
            "resolved_url": resolved,
            "result": result,
            "detail": detail,
        })
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site-dir", default=".")
    parser.add_argument("--site-base-url", default=os.environ.get("SITE_BASE_URL", "https://ironteal.pages.dev"))
    parser.add_argument("--output", default="published-cover-health.csv")
    args = parser.parse_args(argv)

    site_base = urlsplit(args.site_base_url)
    if site_base.scheme != "https" or not site_base.netloc:
        print("ERROR: --site-base-url must be HTTPS", file=sys.stderr)
        return 2
    key = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    if not key:
        print("ERROR: SUPABASE_SERVICE_KEY is required", file=sys.stderr)
        return 2

    try:
        base_url = project_url(Path(args.site_dir).resolve())
        stories = fetch_stories(base_url, key)
        report = audit(stories, args.site_base_url)
    except Exception as exc:
        print(f"ERROR: cover audit could not complete: {exc}", file=sys.stderr)
        return 2

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    fields = ["id", "title", "status", "cover_url", "resolved_url", "result", "detail"]
    with output.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(report)

    counts: dict[str, int] = {}
    for item in report:
        counts[item["result"]] = counts.get(item["result"], 0) + 1
    print("Published/approved story cover audit (read-only)")
    print(f"Stories checked: {len(report)}")
    for status in sorted(counts):
        print(f"{status}: {counts[status]}")
    print(f"CSV report: {output}")
    return 1 if any(item["result"] != "ok" for item in report) else 0


if __name__ == "__main__":
    raise SystemExit(main())
