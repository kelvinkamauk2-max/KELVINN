#!/usr/bin/env python3
"""Validate the local publishing bundle before it is committed for production.

This is a read-only gate: it never edits story records, cover assignments, or files.
Missing editorial photos are reported as warnings because the site has a branded
fallback; broken story pages and broken local image references fail the build.
"""
import argparse
import html
import json
import re
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse


class StoryHTML(HTMLParser):
    def __init__(self):
        super().__init__()
        self.images = []
        self.in_h1 = False
        self.h1_text = []
        self.storybody_depth = 0
        self.storybody_text = []
        self.div_storybody_stack = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag.lower() == "img" and attrs.get("src"):
            self.images.append(attrs["src"])
        if tag.lower() == "h1":
            self.in_h1 = True
        if tag.lower() == "div":
            is_storybody = "storybody" in (attrs.get("class") or "").split()
            self.div_storybody_stack.append(is_storybody)
            if is_storybody:
                self.storybody_depth += 1

    def handle_endtag(self, tag):
        if tag.lower() == "h1":
            self.in_h1 = False
        if tag.lower() == "div" and self.div_storybody_stack:
            if self.div_storybody_stack.pop():
                self.storybody_depth -= 1

    def handle_data(self, data):
        if self.in_h1:
            self.h1_text.append(data)
        if self.storybody_depth:
            self.storybody_text.append(data)


def fail(message, errors):
    errors.append(message)
    print("ERROR:", message)


def valid_image_file(path):
    try:
        head = path.read_bytes()[:16]
    except OSError:
        return False
    return (
        head.startswith(b"\xff\xd8\xff") or
        head.startswith(b"\x89PNG\r\n\x1a\n") or
        head.startswith((b"GIF87a", b"GIF89a")) or
        (head.startswith(b"RIFF") and head[8:12] == b"WEBP")
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site-dir", default=str(Path(__file__).resolve().parent.parent))
    args = parser.parse_args()
    root = Path(args.site_dir).resolve()
    errors, warnings = [], []

    news_path = root / "news.json"
    try:
        news = json.loads(news_path.read_text(encoding="utf-8"))
        items = news.get("items") if isinstance(news, dict) else None
        if not isinstance(items, list) or not items:
            fail("news.json must contain a non-empty items array", errors)
        else:
            invalid = [i for i, item in enumerate(items, 1)
                       if not isinstance(item, dict)
                       or not str(item.get("headline", "")).strip()
                       or urlparse(str(item.get("link", ""))).scheme not in ("http", "https")
                       or not urlparse(str(item.get("link", ""))).netloc]
            if invalid:
                fail("news.json has invalid headline/source links at item(s): " +
                     ", ".join(map(str, invalid[:20])), errors)
    except Exception as exc:
        fail("news.json cannot be parsed: " + str(exc), errors)
        items = []

    feed_path = root / "feed.xml"
    feed_ids = []
    try:
        tree = ET.parse(feed_path)
        rss_items = tree.findall("./channel/item")
        if not rss_items:
            fail("feed.xml contains no published story items", errors)
        for item in rss_items:
            title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            match = re.search(r"/stories/([A-Za-z0-9_-]+)\.html$", urlparse(link).path)
            if not title or not match:
                fail("RSS item is missing a title or valid /stories/<id>.html link: " + link, errors)
                continue
            story_id = match.group(1)
            if story_id in feed_ids:
                fail("Duplicate story in RSS feed: " + story_id, errors)
                continue
            feed_ids.append(story_id)
            story_file = root / "stories" / (story_id + ".html")
            if not story_file.is_file() or story_file.stat().st_size < 300:
                fail("Published RSS story has no usable HTML page: " + story_file.name, errors)
                continue
            page = StoryHTML()
            try:
                page.feed(story_file.read_text(encoding="utf-8"))
            except Exception as exc:
                fail("Cannot parse story page " + story_file.name + ": " + str(exc), errors)
                continue
            headline = " ".join("".join(page.h1_text).split())
            if not headline:
                fail("Story page has no H1 headline: " + story_file.name, errors)
            elif re.search(r"^(?:headline|title|untitled(?: draft)?|draft)$", headline, re.I):
                fail("Story page has a placeholder H1 headline: " + story_file.name, errors)

            body_text = " ".join("".join(page.storybody_text).split())
            body_words = re.findall(r"\b[\w’'-]+\b", body_text)
            if not body_text:
                fail("Story page has no rendered .storybody content: " + story_file.name, errors)
            elif re.search(
                r"\b(?:TODO|TBD|Lorem ipsum|coming soon)\b|full text will be archived here shortly",
                body_text, re.I
            ):
                fail("Story page contains placeholder or fallback article text: " + story_file.name, errors)
            elif len(body_words) < 40:
                fail(
                    "Story page article body is incomplete (%d words; minimum 40): " %
                    len(body_words) + story_file.name,
                    errors
                )
            for src in page.images:
                parsed = urlparse(html.unescape(src))
                if parsed.scheme in ("http", "https"):
                    continue
                rel = parsed.path
                if rel.startswith("/"):
                    local = root / rel.lstrip("/")
                else:
                    local = (story_file.parent / rel).resolve()
                if not local.is_file():
                    fail("Broken local story image in " + story_file.name + ": " + src, errors)
    except Exception as exc:
        fail("feed.xml cannot be parsed: " + str(exc), errors)

    manifest_path = root / "covers.json"
    manifest = {}
    manifest_count = 0
    if manifest_path.exists():
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            if not isinstance(manifest, dict):
                fail("covers.json must be a JSON object", errors)
            else:
                for key, cover in manifest.items():
                    if not isinstance(cover, dict) or not cover.get("url"):
                        fail("Cover manifest entry has no usable URL: " + str(key), errors)
                        continue
                    manifest_count += 1
                    for field in ("creator", "license", "landing", "provider"):
                        if not str(cover.get(field, "")).strip():
                            fail("Cover manifest entry %s is missing attribution field %s" % (key, field), errors)
                    for field in ("url", "landing"):
                        parsed_url = urlparse(str(cover.get(field, "")))
                        if parsed_url.scheme != "https" or not parsed_url.netloc:
                            fail("Cover manifest entry %s has an invalid HTTPS %s URL" % (key, field), errors)
                    filename = cover.get("file")
                    if filename:
                        local = (root / str(filename)).resolve()
                        if root not in local.parents and local != root:
                            fail("Cover manifest path escapes the repository: " + str(filename), errors)
                        elif not local.is_file() or local.stat().st_size == 0:
                            fail("Cover manifest points to a missing/empty local image: " + str(filename), errors)
                        elif not valid_image_file(local):
                            fail("Cover manifest points to a file that is not a valid image: " + str(filename), errors)
        except Exception as exc:
            fail("covers.json cannot be parsed: " + str(exc), errors)
    else:
        warnings.append("covers.json is absent; stories will use available thumbnails or branded fallback.")

    missing_covers = 0
    for story_id in feed_ids:
        cover_key = "story-" + story_id
        manifest_entry = manifest.get(cover_key, {}) if isinstance(manifest, dict) else {}
        local_cover = root / "covers" / (cover_key + ".jpg")
        thumb = root / "thumbs" / (story_id + ".png")
        if not manifest_entry.get("url") and not local_cover.is_file() and not thumb.is_file():
            missing_covers += 1
    if missing_covers:
        warnings.append(f"{missing_covers} published story/stories have no local cover or thumbnail; branded fallback is expected.")
    if not (root / "og" / "newsroom-card.png").is_file():
        fail("Branded fallback image og/newsroom-card.png is missing", errors)

    for warning in warnings:
        print("WARNING:", warning)
    print(json.dumps({
        "newsItems": len(items),
        "publishedFeedStories": len(feed_ids),
        "coverManifestEntries": manifest_count,
        "storiesWithoutLocalCoverOrThumbnail": missing_covers,
        "errors": len(errors),
        "warnings": len(warnings),
        "readOnly": True
    }, indent=2))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
