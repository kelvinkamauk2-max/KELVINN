#!/usr/bin/env python3
"""Copy licensed external story-cover images into the site's own covers/ directory.

This avoids third-party hotlink/rate-limit failures on article hero images while
preserving the original source, attribution, licence and landing-page metadata.
The cover workflow runs this after candidate discovery and before publishing the
manifest, then its normal patch-only step updates Supabase after Cloudflare serves
the new local files.
"""
from __future__ import annotations

import hashlib
import io
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = ROOT / "covers.json"
COVERS_DIR = ROOT / "covers"
MAX_BYTES = 25 * 1024 * 1024
MAX_DIMENSIONS = (1600, 1200)
TIMEOUT_SECONDS = 25
MAX_DOWNLOADS = 100
USER_AGENT = "IronTealCoverLocalizer/1.0 (licensed editorial cover assets)"

# These two earlier direct upload.wikimedia.org paths were malformed. Resolve
# their exact Commons filenames through Special:FilePath before localizing.
def commons_file_url(filename: str, width: int = 1280) -> str:
    return (
        "https://commons.wikimedia.org/wiki/Special:FilePath/"
        + urllib.parse.quote(filename, safe="")
        + f"?width={width}"
    )

URL_OVERRIDES = {
    "story-a32b251a-b123-4df9-99e3-ee5755e5823e": commons_file_url("PrepaymentMeter.jpg"),
    "story-e4ee3297-3d97-43a1-9474-08b833240109": commons_file_url(
        "Google-Deep Mind headquarters in London, 6 Pancras Square.jpg"
    ),
}


def download_image(url: str) -> tuple[bytes, int, int]:
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
        },
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
        status = getattr(response, "status", 200)
        if status != 200:
            raise RuntimeError(f"HTTP {status}")
        content_type = (response.headers.get("Content-Type") or "").lower()
        if content_type and not content_type.startswith("image/"):
            raise RuntimeError(f"non-image response: {content_type}")
        data = response.read(MAX_BYTES + 1)
    if not data:
        raise RuntimeError("empty image response")
    if len(data) > MAX_BYTES:
        raise RuntimeError(f"image exceeds {MAX_BYTES} bytes")
    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()
        with Image.open(io.BytesIO(data)) as source:
            image = ImageOps.exif_transpose(source)
            if getattr(image, "is_animated", False):
                image.seek(0)
            if image.width < 320 or image.height < 240:
                raise RuntimeError(f"image too small: {image.width}x{image.height}")
            original_width, original_height = image.size
            image.thumbnail(MAX_DIMENSIONS, Image.Resampling.LANCZOS)
            if image.mode != "RGB":
                image = image.convert("RGB")
            output = io.BytesIO()
            image.save(output, format="JPEG", quality=88, optimize=True, progressive=True)
            return output.getvalue(), original_width, original_height
    except (UnidentifiedImageError, OSError) as exc:
        raise RuntimeError(f"image decode failed: {exc}") from exc


def main() -> int:
    if not MANIFEST_PATH.exists():
        raise SystemExit("covers.json is missing")
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    COVERS_DIR.mkdir(parents=True, exist_ok=True)

    localized = []
    skipped = []
    failed = []
    seen_hashes: dict[str, str] = {}
    started = time.monotonic()

    # Reserve hashes for existing local assets too, so this pass does not
    # introduce a duplicate image under a second story ID.
    for key, entry in manifest.items():
        if not key.startswith("story-") or not isinstance(entry, dict):
            continue
        file_name = entry.get("file")
        if file_name:
            path = ROOT / str(file_name)
            if path.is_file():
                try:
                    digest = hashlib.sha256(path.read_bytes()).hexdigest()
                    seen_hashes.setdefault(digest, key)
                except OSError:
                    pass

    for key, entry in manifest.items():
        if not key.startswith("story-") or not isinstance(entry, dict):
            continue
        file_name = str(entry.get("file") or "").strip()
        if file_name and (ROOT / file_name).is_file():
            skipped.append({"key": key, "reason": "already local"})
            continue

        source_url = str(entry.get("url") or "").strip()
        if key in URL_OVERRIDES:
            source_url = URL_OVERRIDES[key]
            entry["url"] = source_url
            entry["original_url"] = source_url
        if not source_url.startswith(("https://", "http://")):
            skipped.append({"key": key, "reason": "no external image URL"})
            continue
        if not all(str(entry.get(field) or "").strip() for field in ("creator", "license", "landing")):
            skipped.append({"key": key, "reason": "missing attribution or licence metadata"})
            continue
        if len(localized) >= MAX_DOWNLOADS:
            skipped.append({"key": key, "reason": "download limit reached"})
            continue
        if time.monotonic() - started > 900:
            skipped.append({"key": key, "reason": "15-minute localization budget reached"})
            continue

        try:
            image_bytes, original_width, original_height = download_image(source_url)
            digest = hashlib.sha256(image_bytes).hexdigest()
            duplicate_of = seen_hashes.get(digest)
            if duplicate_of and duplicate_of != key:
                failed.append({"key": key, "reason": f"duplicate image bytes already used by {duplicate_of}"})
                continue

            relative = f"covers/{key}.jpg"
            target = ROOT / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(image_bytes)
            entry["file"] = relative
            entry["local_width"] = Image.open(io.BytesIO(image_bytes)).width
            entry["local_height"] = Image.open(io.BytesIO(image_bytes)).height
            entry["source_width"] = original_width
            entry["source_height"] = original_height
            seen_hashes[digest] = key
            localized.append({
                "key": key,
                "file": relative,
                "bytes": len(image_bytes),
                "source": source_url,
            })
            print(f"LOCALIZED {key} -> {relative} ({len(image_bytes)} bytes)")
        except Exception as exc:  # keep the rest of the repair pass moving
            failed.append({"key": key, "url": source_url, "reason": str(exc)})
            print(f"SKIPPED {key}: {exc}")

    if localized or any(key in URL_OVERRIDES for key in manifest):
        MANIFEST_PATH.write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    summary = {
        "localized": len(localized),
        "already_local_or_skipped": len(skipped),
        "failed": len(failed),
        "files": localized,
        "skipped": skipped,
        "failures": failed,
    }
    print("COVER LOCALIZATION SUMMARY " + json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
