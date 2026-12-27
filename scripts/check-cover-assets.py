#!/usr/bin/env python3
"""Read-only verification of local cover files referenced by covers.json."""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import sys
import time
from pathlib import Path, PurePosixPath
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen

USER_AGENT = "IronTeal-Cover-Asset-Health/1.0"
ALLOWED_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}


def load_cover_paths(manifest_path: Path) -> list[str]:
    """Return unique, safe local cover paths from the manifest."""
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"Could not read cover manifest: {exc}") from exc
    if not isinstance(manifest, dict):
        raise ValueError("Cover manifest must be a JSON object")

    paths: set[str] = set()
    for story_key, record in manifest.items():
        if not isinstance(record, dict):
            raise ValueError(f"Manifest entry {story_key!r} is not an object")
        raw_path = record.get("file")
        if raw_path in (None, ""):
            continue
        if not isinstance(raw_path, str):
            raise ValueError(f"Manifest entry {story_key!r} has a non-text file path")
        path = PurePosixPath(raw_path)
        if (
            path.is_absolute()
            or len(path.parts) != 2
            or path.parts[0] != "covers"
            or ".." in path.parts
            or path.suffix.lower() not in ALLOWED_SUFFIXES
        ):
            raise ValueError(f"Unsafe or unsupported cover path for {story_key!r}: {raw_path!r}")
        paths.add(path.as_posix())

    if not paths:
        raise ValueError("No local cover files were found in the manifest")
    return sorted(paths)


def check_live_asset(url: str, timeout: float = 15.0) -> int:
    """Fetch only the first byte of an asset and return its successful status."""
    request = Request(
        url,
        headers={"User-Agent": USER_AGENT, "Range": "bytes=0-0", "Cache-Control": "no-cache"},
        method="GET",
    )
    last_error: Exception | None = None
    # Cloudflare Pages can expose the new manifest at an edge before every
    # newly uploaded object is visible there. Retry transient 404/5xx responses
    # briefly rather than failing the whole repair on the first edge miss.
    for attempt in range(6):
        try:
            with urlopen(request, timeout=timeout) as response:
                status = getattr(response, "status", None)
                if status is None:
                    status = response.getcode()
                if not 200 <= status < 300:
                    raise RuntimeError(f"HTTP {status}")
                response.read(1)
                return status
        except HTTPError as exc:
            last_error = RuntimeError(f"HTTP {exc.code}")
            if exc.code not in (404, 408, 425, 429, 500, 502, 503, 504):
                raise last_error from exc
        except (URLError, TimeoutError, OSError) as exc:
            last_error = RuntimeError(str(exc))
        if attempt < 5:
            time.sleep(min(2 + attempt * 2, 10))
    raise last_error or RuntimeError("asset check failed after retries")


def verify_assets(
    site_dir: Path,
    base_url: str,
    paths: list[str],
    timeout: float = 15.0,
    workers: int = 8,
) -> list[str]:
    """Check manifest files exist locally and respond from the live site."""
    failures: list[str] = []
    present: list[str] = []
    for relative in paths:
        if not (site_dir / relative).is_file():
            failures.append(f"{relative}: missing from repository checkout")
        else:
            present.append(relative)

    def check(relative: str) -> tuple[str, str | None]:
        # Cache-bust a previous negative CDN response for newly deployed assets.
        url = base_url.rstrip("/") + "/" + quote(relative, safe="/") + "?covercheck=20261227"
        try:
            status = check_live_asset(url, timeout)
            return relative, None if 200 <= status < 300 else f"HTTP {status}"
        except RuntimeError as exc:
            return relative, str(exc)

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        for relative, error in pool.map(check, present):
            if error:
                failures.append(f"{relative}: {error}")
    return failures


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site-dir", default=".", help="Repository checkout root")
    parser.add_argument("--manifest", default="covers.json", help="Cover manifest path, relative to site-dir")
    parser.add_argument("--base-url", default="https://ironteal.pages.dev", help="Live site base URL")
    parser.add_argument("--timeout", type=float, default=15.0)
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args(argv)

    parsed = urlsplit(args.base_url)
    if parsed.scheme != "https" or not parsed.netloc or parsed.query or parsed.fragment:
        print("ERROR: base URL must be a clean HTTPS origin or base path", file=sys.stderr)
        return 2
    if args.timeout <= 0 or args.workers <= 0:
        print("ERROR: timeout and workers must be positive", file=sys.stderr)
        return 2

    root = Path(args.site_dir).resolve()
    try:
        paths = load_cover_paths(root / args.manifest)
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2

    failures = verify_assets(root, args.base_url, paths, args.timeout, args.workers)
    checked = len(paths) - sum("missing from repository checkout" in item for item in failures)
    print(f"Cover asset check: {len(paths)} manifest entries; {checked} live URL checks attempted.")
    if failures:
        for failure in failures:
            print(f"FAIL: {failure}")
        print(f"FAILED: {len(failures)} cover asset issue(s).")
        return 1
    print(f"PASS: all {len(paths)} manifest-backed cover assets exist and respond from the live site.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
