#!/usr/bin/env python3
"""Generate branded 1200x630 social thumbnails for published stories.

Reads the published stories from Supabase (public anon key) and writes
thumbs/<story-id>.png: dark teal gradient, category kicker, serif headline,
byline and brand line. The story exporter picks these up as og:image when the
file exists. Run before scripts/export-stories.js in the daily workflow.
"""

import argparse
import os
import re
import sys
from datetime import datetime
from pathlib import Path

BASE_URL = os.environ.get("SITE_BASE_URL", "https://kelvinkamauk2-max.github.io/KELVINN").rstrip("/")
MONTHS = ["January", "February", "March", "April", "May", "June",
          "July", "August", "September", "October", "November", "December"]
W, H = 1200, 630

SERIF_BOLD = [
    "C:/Windows/Fonts/georgiab.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
]
SANS_BOLD = [
    "C:/Windows/Fonts/segoeuib.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]
SANS = [
    "C:/Windows/Fonts/segoeui.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
]


def load_font(candidates, size, hinting="normal"):
    from PIL import ImageFont

    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def read_supabase_config(site):
    path = site / "supabase-config.js"
    cfg = path.read_text(encoding="utf-8")
    url = re.search(r'var SUPABASE_URL\s*=\s*"([^"]+)"', cfg)
    key = re.search(r'var SUPABASE_ANON_KEY\s*=\s*"([^"]+)"', cfg)
    return (url.group(1), key.group(1)) if url and key else (None, None)


def fetch_published(url, key):
    if not url or not key:
        return []
    import httpx

    r = httpx.get(
        url.rstrip("/") + "/rest/v1/stories",
        params={
            "select": "id,title,dek,category,author_name,published_at",
            "status": "eq.published",
            "order": "published_at.desc",
            "limit": "200",
        },
        headers={"apikey": key, "Authorization": "Bearer " + key},
        timeout=25,
        trust_env=False,
    )
    r.raise_for_status()
    return r.json() or []


def date_label(iso):
    try:
        d = datetime.fromisoformat((iso or "").replace("Z", "+00:00"))
        return f"{d.day} {MONTHS[d.month - 1]} {d.year}"
    except Exception:
        return ""


def wrap_lines(draw, text, font, max_width):
    words = str(text or "").split()
    lines, current = [], ""
    for word in words:
        trial = (current + " " + word).strip()
        if draw.textlength(trial, font=font) <= max_width:
            current = trial
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def fit_headline(draw, text, max_width, max_height):
    for size in (66, 60, 54, 48, 42):
        font = load_font(SERIF_BOLD, size)
        lines = wrap_lines(draw, text, font, max_width)
        if len(lines) <= 4 and len(lines) * int(size * 1.22) <= max_height:
            return font, lines, size
    font = load_font(SERIF_BOLD, 42)
    lines = wrap_lines(draw, text, font, max_width)[:5]
    if len(lines) == 5:
        lines[4] = lines[4].rstrip(" ,.;:") + "…"
    return font, lines, 42


def render(story, out_path):
    from PIL import Image, ImageDraw, ImageFilter

    img = Image.new("RGB", (W, H), "#041C1A")
    draw = ImageDraw.Draw(img)

    for y in range(H):
        t = y / H
        r = int(0x0F + (0x03 - 0x0F) * t)
        g = int(0x54 + (0x1C - 0x54) * t)
        b = int(0x4C + (0x1A - 0x4C) * t)
        draw.line([(0, y), (W, y)], fill=(r, g, b))

    glow = Image.new("RGB", (W, H), "#041C1A")
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse([W - 420, -260, W + 140, 300], fill="#0D6E63")
    glow = glow.filter(ImageFilter.GaussianBlur(120))
    img = Image.blend(img, glow, 0.45)
    draw = ImageDraw.Draw(img)

    draw.rectangle([28, 28, W - 29, H - 29], outline="#1E6A60", width=1)

    category = (story.get("category") or "News").upper()
    kicker_font = load_font(SANS_BOLD, 25)
    x = 80
    for ch in category:
        draw.text((x, 86), ch, font=kicker_font, fill="#2DD4BF")
        x += draw.textlength(ch, font=kicker_font) + 6

    head_font, lines, size = fit_headline(draw, story.get("title") or "Untitled", 1040, 300)
    y = 148
    for line in lines:
        draw.text((78, y), line, font=head_font, fill="#F5FBF9")
        y += int(size * 1.22)

    author = story.get("author_name") or "IronTeal"
    byline = "By " + author + ((" · " + date_label(story.get("published_at"))) if date_label(story.get("published_at")) else "")
    draw.text((80, 486), byline, font=load_font(SANS, 27), fill="#A9C9C2")

    draw.line([(80, 552), (1120, 552)], fill="#17544C", width=2)
    brand_font = load_font(SERIF_BOLD, 44)
    draw.text((80, 566), "Iron", font=brand_font, fill="#F5FBF9")
    iron_w = draw.textlength("Iron", font=brand_font)
    draw.text((80 + iron_w, 566), "Teal", font=brand_font, fill="#2DD4BF")
    teal_end = 80 + iron_w + draw.textlength("Teal", font=brand_font)

    diamond_x = teal_end + 20
    draw.polygon([(diamond_x + 9, 574), (diamond_x + 18, 583), (diamond_x + 9, 592), (diamond_x, 583)],
                 fill="#2DD4BF")

    site_font = load_font(SANS, 22)
    site_text = BASE_URL.replace("https://", "")
    draw.text((1120 - draw.textlength(site_text, font=site_font), 582), site_text,
              font=site_font, fill="#6FA79C")

    img.save(out_path, "PNG", optimize=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site-dir", default=str(Path(__file__).resolve().parent.parent))
    args = parser.parse_args()
    site = Path(args.site_dir).resolve()

    url, key = read_supabase_config(site)
    stories = fetch_published(url, key)
    if not stories:
        print("no published stories; no thumbnails written")
        return 0

    out_dir = site / "thumbs"
    out_dir.mkdir(exist_ok=True)
    keep = set()
    for story in stories:
        sid = story.get("id")
        if not sid:
            continue
        keep.add(sid + ".png")
        render(story, out_dir / (sid + ".png"))

    for f in out_dir.iterdir():
        if f.suffix == ".png" and f.name not in keep:
            f.unlink()

    print(f"thumbnails: {len(keep)} branded images in thumbs/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
