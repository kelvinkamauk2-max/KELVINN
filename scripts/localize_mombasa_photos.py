#!/usr/bin/env python3
"""Fetch five reviewed Mombasa Wikimedia originals and localize the research draft."""
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import hashlib
import io
import time

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSET_DIR = ROOT / "research-kit" / "assets" / "mombasa"
ARTICLE = ROOT / "research-kit" / "articles" / "2026-12-30-explore-kenya-mombasa-heritage-wildlife-indian-ocean.md"
CREDITS = ROOT / "research-kit" / "assets" / "mombasa-photo-credits.md"
USER_AGENT = "IronTealEditorialAssetLocalizer/1.1 (https://github.com/kelvinkamauk2-max/KELVINN)"
MAX_ATTEMPTS = 6
PHOTOS = [
    ("lead-cover.jpg", "https://upload.wikimedia.org/wikipedia/commons/b/bf/View_of_mombasa.jpg", "View of the Indian Ocean framed by Fort Jesus", "Kensta87", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:View_of_mombasa.jpg"),
    ("fort-jesus.jpg", "https://upload.wikimedia.org/wikipedia/commons/5/54/Fort_Jesus%2C_Mombasa_Kenya.jpg", "Fort Jesus interior and historic cannon display", "Maimbawa", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Fort_Jesus,_Mombasa_Kenya.jpg"),
    ("old-town.jpg", "https://upload.wikimedia.org/wikipedia/commons/a/a3/Old_Town%2C_Mombasa%2C_Kenya.jpg", "A street in Mombasa Old Town near Fort Jesus", "Mutisya Maingi", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Old_Town,_Mombasa,_Kenya.jpg"),
    ("haller-park.jpg", "https://upload.wikimedia.org/wikipedia/commons/d/dd/Haller_Park.jpg", "Restored pond and forest landscape at Haller Park", "Danish Dhamani", "CC BY-SA 3.0", "https://commons.wikimedia.org/wiki/File:Haller_Park.jpg"),
    ("mombasa-marine-park.jpg", "https://upload.wikimedia.org/wikipedia/commons/c/c5/Wooden_boat_off-shore_in_Mombasa%27s_Marine_Park.jpg", "A wooden boat offshore in Mombasa Marine Park", "McKay Savage", "CC BY 2.0", "https://commons.wikimedia.org/wiki/File:Wooden_boat_off-shore_in_Mombasa%27s_Marine_Park.jpg"),
]


def retry_delay(error, attempt):
    """Respect Wikimedia's Retry-After response, otherwise back off exponentially."""
    retry_after = error.headers.get("Retry-After") if error.headers else None
    if retry_after:
        try:
            return max(1, min(120, int(retry_after)))
        except ValueError:
            try:
                seconds = (parsedate_to_datetime(retry_after) - parsedate_to_datetime(
                    time.strftime("%a, %d %b %Y %H:%M:%S GMT", time.gmtime())
                )).total_seconds()
                return max(1, min(120, int(seconds)))
            except (TypeError, ValueError, OverflowError):
                pass
    return min(60, 5 * (2 ** (attempt - 1)))


def download(url):
    request = Request(url, headers={
        "User-Agent": USER_AGENT,
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        "Referer": "https://commons.wikimedia.org/",
    })
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            with urlopen(request, timeout=90) as response:
                if response.status != 200:
                    raise RuntimeError("Download failed: HTTP " + str(response.status))
                data = response.read()
            if len(data) < 10000:
                raise RuntimeError("Unexpectedly small image: " + url)
            with Image.open(io.BytesIO(data)) as image:
                image.verify()
            return data
        except HTTPError as error:
            if error.code not in {429, 500, 502, 503, 504} or attempt == MAX_ATTEMPTS:
                raise RuntimeError(
                    "Wikimedia download failed after " + str(attempt) +
                    " attempt(s): HTTP " + str(error.code) + " for " + url
                ) from error
            delay = retry_delay(error, attempt)
            print(
                "Wikimedia throttled the request (HTTP " + str(error.code) +
                "); retrying in " + str(delay) + " seconds (attempt " +
                str(attempt + 1) + "/" + str(MAX_ATTEMPTS) + ").",
                flush=True,
            )
            time.sleep(delay)
        except (URLError, TimeoutError) as error:
            if attempt == MAX_ATTEMPTS:
                raise RuntimeError(
                    "Wikimedia download failed after " + str(attempt) +
                    " attempts for " + url + ": " + str(error)
                ) from error
            delay = min(60, 5 * (2 ** (attempt - 1)))
            print("Temporary download error; retrying in " + str(delay) + " seconds.", flush=True)
            time.sleep(delay)
    raise RuntimeError("Download retry loop ended unexpectedly: " + url)


def main():
    if not ARTICLE.is_file() or not CREDITS.is_file():
        raise SystemExit("Expected Mombasa article or photo-credit register is missing.")
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    downloaded = {}
    for index, (filename, url, alt, author, licence, source) in enumerate(PHOTOS):
        if index:
            # Space requests to avoid triggering Wikimedia's rate limiter.
            time.sleep(2)
        data = download(url)
        with Image.open(io.BytesIO(data)) as image:
            image_format, width, height = image.format, image.width, image.height
        if image_format not in {"JPEG", "PNG", "WEBP"} or width < 800 or height < 450:
            raise RuntimeError("Image validation failed: " + filename)
        (ASSET_DIR / filename).write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        downloaded[filename] = (digest, width, height, alt, author, licence, source)
        print("Verified " + filename + ": " + str(width) + "x" + str(height) + ", " + str(len(data)) + " bytes, sha256=" + digest, flush=True)

    article = ARTICLE.read_text(encoding="utf-8")
    replacements = {
        "https://upload.wikimedia.org/wikipedia/commons/5/54/Fort_Jesus%2C_Mombasa_Kenya.jpg": "../assets/mombasa/fort-jesus.jpg",
        "https://upload.wikimedia.org/wikipedia/commons/a/a3/Old_Town%2C_Mombasa%2C_Kenya.jpg": "../assets/mombasa/old-town.jpg",
        "https://upload.wikimedia.org/wikipedia/commons/d/dd/Haller_Park.jpg": "../assets/mombasa/haller-park.jpg",
        "https://upload.wikimedia.org/wikipedia/commons/c/c5/Wooden_boat_off-shore_in_Mombasa%27s_Marine_Park.jpg": "../assets/mombasa/mombasa-marine-park.jpg",
    }
    for old, new in replacements.items():
        if old in article:
            article = article.replace(old, new)
        elif new not in article:
            raise RuntimeError("Expected original or localized image path missing from article: " + old)

    markers = (
        "*Editorial status: Research-backed draft for review. Not submitted to the CMS and not approved for publication.*",
        "*Editorial status: Research-based*",
    )
    marker = next((candidate for candidate in markers if candidate in article), None)
    if marker is None:
        raise RuntimeError("Article metadata insertion point not found; expected a known editorial-status marker.")
    if "../assets/mombasa/lead-cover.jpg" not in article:
        cover = "\\n![View of the Indian Ocean framed by Fort Jesus](../assets/mombasa/lead-cover.jpg)\\n\\n*Lead photograph: View of Mombasa — Kensta87, CC BY-SA 4.0. [Image source and licence](https://commons.wikimedia.org/wiki/File:View_of_mombasa.jpg).*\\n"
        article = article.replace(marker, marker + "\\n" + cover, 1)
    ARTICLE.write_text(article, encoding="utf-8")

    credits = CREDITS.read_text(encoding="utf-8")
    credits = credits.split("## Localized lead cover", 1)[0].rstrip()
    credits += "\n\n## Localized lead cover\n\n"
    credits += "| Story placement | Local file | Photograph | Photographer | Licence | Source |\n"
    credits += "|---|---|---|---|---|---|\n"
    credits += "| Lead cover | research-kit/assets/mombasa/lead-cover.jpg | View of the Indian Ocean framed by Fort Jesus | Kensta87 | CC BY-SA 4.0 | https://commons.wikimedia.org/wiki/File:View_of_mombasa.jpg |\n"
    credits += "\n## Localized file verification\n\n"
    for filename, item in downloaded.items():
        digest, width, height, alt, author, licence, source = item
        credits += "- " + filename + " — " + str(width) + " x " + str(height) + "; SHA-256 " + digest + "; " + author + ", " + licence + "; " + source + ". Alt text: " + alt + ".\n"
    CREDITS.write_text(credits, encoding="utf-8")
    print("Localized all five photographs and updated article and credit register.", flush=True)


if __name__ == "__main__":
    main()
