#!/usr/bin/env python3
"""Fetch five reviewed Mombasa Wikimedia originals and localize the research draft."""
from pathlib import Path
from urllib.request import Request, urlopen
import hashlib
import io
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSET_DIR = ROOT / "research-kit" / "assets" / "mombasa"
ARTICLE = ROOT / "research-kit" / "articles" / "2026-12-30-explore-kenya-mombasa-heritage-wildlife-indian-ocean.md"
CREDITS = ROOT / "research-kit" / "assets" / "mombasa-photo-credits.md"
PHOTOS = [
    ("lead-cover.jpg", "https://upload.wikimedia.org/wikipedia/commons/b/bf/View_of_mombasa.jpg", "View of the Indian Ocean framed by Fort Jesus", "Kensta87", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:View_of_mombasa.jpg"),
    ("fort-jesus.jpg", "https://upload.wikimedia.org/wikipedia/commons/5/54/Fort_Jesus%2C_Mombasa_Kenya.jpg", "Fort Jesus interior and historic cannon display", "Maimbawa", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Fort_Jesus,_Mombasa_Kenya.jpg"),
    ("old-town.jpg", "https://upload.wikimedia.org/wikipedia/commons/a/a3/Old_Town%2C_Mombasa%2C_Kenya.jpg", "A street in Mombasa Old Town near Fort Jesus", "Mutisya Maingi", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Old_Town,_Mombasa,_Kenya.jpg"),
    ("haller-park.jpg", "https://upload.wikimedia.org/wikipedia/commons/d/dd/Haller_Park.jpg", "Restored pond and forest landscape at Haller Park", "Danish Dhamani", "CC BY-SA 3.0", "https://commons.wikimedia.org/wiki/File:Haller_Park.jpg"),
    ("mombasa-marine-park.jpg", "https://upload.wikimedia.org/wikipedia/commons/c/c5/Wooden_boat_off-shore_in_Mombasa%27s_Marine_Park.jpg", "A wooden boat offshore in Mombasa Marine Park", "McKay Savage", "CC BY 2.0", "https://commons.wikimedia.org/wiki/File:Wooden_boat_off-shore_in_Mombasa%27s_Marine_Park.jpg"),
]
def download(url):
    request = Request(url, headers={"User-Agent": "IronTealEditorialAssetLocalizer/1.0"})
    with urlopen(request, timeout=60) as response:
        if response.status != 200:
            raise RuntimeError("Download failed: HTTP " + str(response.status))
        data = response.read()
    if len(data) < 10000:
        raise RuntimeError("Unexpectedly small image: " + url)
    with Image.open(io.BytesIO(data)) as image:
        image.verify()
    return data

def main():
    if not ARTICLE.is_file() or not CREDITS.is_file():
        raise SystemExit("Expected Mombasa article or photo-credit register is missing.")
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    downloaded = {}
    for filename, url, alt, author, licence, source in PHOTOS:
        data = download(url)
        with Image.open(io.BytesIO(data)) as image:
            image_format, width, height = image.format, image.width, image.height
        if image_format not in {"JPEG", "PNG", "WEBP"} or width < 800 or height < 450:
            raise RuntimeError("Image validation failed: " + filename)
        (ASSET_DIR / filename).write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        downloaded[filename] = (digest, width, height, alt, author, licence, source)
        print("Verified " + filename + ": " + str(width) + "x" + str(height) + ", " + str(len(data)) + " bytes, sha256=" + digest)
    article = ARTICLE.read_text(encoding="utf-8")
    replacements = {
        "https://upload.wikimedia.org/wikipedia/commons/5/54/Fort_Jesus%2C_Mombasa_Kenya.jpg": "../assets/mombasa/fort-jesus.jpg",
        "https://upload.wikimedia.org/wikipedia/commons/a/a3/Old_Town%2C_Mombasa%2C_Kenya.jpg": "../assets/mombasa/old-town.jpg",
        "https://upload.wikimedia.org/wikipedia/commons/d/dd/Haller_Park.jpg": "../assets/mombasa/haller-park.jpg",
        "https://upload.wikimedia.org/wikipedia/commons/c/c5/Wooden_boat_off-shore_in_Mombasa%27s_Marine_Park.jpg": "../assets/mombasa/mombasa-marine-park.jpg",
    }
    for old, new in replacements.items():
        if old not in article:
            raise RuntimeError("Expected image URL missing from article: " + old)
        article = article.replace(old, new)
    marker = "*Editorial status: Research-backed draft for review. Not submitted to the CMS and not approved for publication.*"
    if marker not in article:
        raise RuntimeError("Article metadata insertion point not found.")
    if "../assets/mombasa/lead-cover.jpg" not in article:
        cover = "\n![View of the Indian Ocean framed by Fort Jesus](../assets/mombasa/lead-cover.jpg)\n\n*Lead photograph: View of Mombasa — Kensta87, CC BY-SA 4.0. [Image source and licence](https://commons.wikimedia.org/wiki/File:View_of_mombasa.jpg).*\n"
        article = article.replace(marker, marker + "\n" + cover, 1)
    ARTICLE.write_text(article, encoding="utf-8")
    credits = CREDITS.read_text(encoding="utf-8")
    if "## Localized lead cover" not in credits:
        credits += "\n\n## Localized lead cover\n\n| Story placement | Local file | Photograph | Photographer | Licence | Source |\n|---|---|---|---|---|---|\n| Lead cover | research-kit/assets/mombasa/lead-cover.jpg | View of the Indian Ocean framed by Fort Jesus | Kensta87 | CC BY-SA 4.0 | https://commons.wikimedia.org/wiki/File:View_of_mombasa.jpg |\n"
        credits += "\n## Localized file verification\n\n"
        for filename, item in downloaded.items():
            digest, width, height, alt, author, licence, source = item
            credits += "- " + filename + " — " + str(width) + " x " + str(height) + "; SHA-256 " + digest + "; " + author + ", " + licence + "; " + source + ". Alt text: " + alt + ".\n"
        CREDITS.write_text(credits, encoding="utf-8")
    print("Localized all five photographs and updated article and credit register.")

if __name__ == "__main__":
    main()
