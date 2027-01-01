#!/usr/bin/env python3
"""Source real cover photos for stories, store them in covers/ and cover_url.

Providers, tried in order:
  1. Unsplash      UNSPLASH_ACCESS_KEY       free commercial license, attribution required
  2. Wikimedia     none                      Commons photos, public-domain/CC licensing
  3. Openverse     none (anonymous)          CC0 / public domain / CC BY / CC BY-SA
  4. Pexels        PEXELS_API_KEY            commercial-use, attribution welcome

Writes:
  covers/<key>.jpg    local-provider photos only; Unsplash photos stay hotlinked
  covers.json         per-key credit, photographer profile and source page
  stories.cover_url   only when blank, unless --force is explicitly supplied

Unsplash API images are hotlinked from photo.urls and are never downloaded/re-hosted.

Run:
  python scripts/fetch-covers.py                    # new research drafts + stories
  python scripts/fetch-covers.py --max 40 --force   # refetch everything
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
import html
import json
import os
import re
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "research-kit"))
from provider_health import record_event

HERE = os.path.dirname(os.path.abspath(__file__))
SITE_DIR = os.path.dirname(HERE)
ARTICLES = os.path.join(SITE_DIR, "research-kit", "articles")
COVERS_DIR = os.path.join(SITE_DIR, "covers")
MANIFEST = os.path.join(SITE_DIR, "covers.json")
DEFAULT_SITE = "https://ironteal.pages.dev"
BROKEN_STORY_COVER_KEYS = set()
VALID_EXISTING_STORY_COVER_KEYS = set()

UA = "IronTealBot/1.0 (+%s; cover photos)" % DEFAULT_SITE
TIMEOUT = 25
MAX_BYTES = 15 * 1024 * 1024

CURATED = {
    "2026-12-12-ai-adoption-inside-pr-and-communications-agencies": "press conference journalists",
    "2026-12-12-ai-agents-in-business-workflows": "team working laptops office",
    "2026-12-12-enterprise-ai-adoption-and-roi": "conference room table chairs",
    "2026-12-11-marketing-technology-consolidation-and-agency-economics": "creative studio office",
    "2026-12-11-ai-monetization-strategies-at-big-tech-companies": "people using smartphones",
    "2026-12-10-tech-earnings-and-ai-capital-spending": "data center server racks",
    "2026-12-10-enterprise-ai-adoption-and-roi": "team working laptops office",
    "2026-12-10-ai-regulation-and-policy-affecting-technology-firms": "parliament building",
    "2026-12-10-ai-monetization-strategies-at-big-tech-companies": "developer laptop screen",
    "2026-12-10-ai-adoption-inside-pr-and-communications-agencies": "public relations event microphones",
    "2026-12-10-ai-agents-in-business-workflows": "warehouse logistics workers",
    "2026-12-10-media-and-publishing-economics-in-the-ai-era": "newspaper stack",
}

STOP = set(
    """a an and are as at be but by for from has have how in into is it its
    now of on or over the their this to up what when where which who why with
    your you data report shows new says says""".split()
)


def get(url, headers=None, data=None, method=None, provider=None):
    req = urllib.request.Request(url, data=data, method=method, headers={
        "User-Agent": UA, "Accept": "application/json, */*",
        **(headers or {}),
    })
    started = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            if provider:
                record_event(provider, url, getattr(r, "status", 200), r.headers,
                             (time.monotonic() - started) * 1000)
            return r.read()
    except urllib.error.HTTPError as exc:
        if provider:
            record_event(provider, url, exc.code, exc.headers,
                         (time.monotonic() - started) * 1000, "http_error")
        raise
    except (urllib.error.URLError, TimeoutError) as exc:
        if provider:
            record_event(provider, url, None, None, (time.monotonic() - started) * 1000,
                         "timeout" if isinstance(exc, TimeoutError) else "network_error")
        raise


def get_json(url, headers=None, provider=None):
    return json.loads(get(url, headers=headers, provider=provider).decode("utf-8"))


def supabase_headers(key):
    """Use new Supabase API keys as apikeys, not as JWT bearer tokens."""
    headers = {"apikey": key}
    if not key.startswith("sb_secret_"):
        headers["Authorization"] = "Bearer " + key
    return headers


def read_project_config():
    try:
        text = open(os.path.join(SITE_DIR, "supabase-config.js"), encoding="utf-8").read()
    except OSError:
        return "", ""
    url = re.search(r'SUPABASE_URL\s*=\s*"([^"]+)"', text)
    key = re.search(r'SUPABASE_ANON_KEY\s*=\s*"([^"]+)"', text)
    return (url.group(1).rstrip("/") if url else "",
            key.group(1) if key else "")


def clean(text):
    text = re.sub(r"<[^>]+>", "", str(text or ""))
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def keywords(title):
    words = [w.strip(".,:;!?\"'()") for w in re.split(r"\s+", title)]
    keep = [w for w in words if w and w.lower() not in STOP and (len(w) > 2 or w.isupper())]
    return " ".join(keep[:5]) or title


# --- providers -------------------------------------------------------------

def pexels(query):
    key = os.environ.get("PEXELS_API_KEY", "").strip()
    if not key:
        return []
    url = "https://api.pexels.com/v1/search?" + urllib.parse.urlencode(
        {"query": query, "orientation": "landscape", "per_page": 10, "size": "large"})
    out = []
    for p in get_json(url, {"Authorization": key}, provider="Pexels").get("photos", []):
        src = p.get("src") or {}
        out.append({
            "url": src.get("large2x") or src.get("original") or src.get("large"),
            "width": p.get("width"), "height": p.get("height"),
            "creator": p.get("photographer") or "Pexels contributor",
            "license": "Pexels License", "license_url": "https://www.pexels.com/license/",
            "landing": p.get("url"), "provider": "Pexels", "alt": clean(p.get("alt")),
        })
    return out


def unsplash(query):
    key = os.environ.get("UNSPLASH_ACCESS_KEY", "").strip()
    if not key:
        return []
    url = "https://api.unsplash.com/search/photos?" + urllib.parse.urlencode(
        {"query": query, "orientation": "landscape", "per_page": 10})
    out = []
    for p in get_json(url, {"Authorization": "Client-ID " + key}, provider="Unsplash").get("results", []):
        src = p.get("urls") or {}
        user = p.get("user") or {}
        links = p.get("links") or {}
        profile = user.get("links") or {}
        out.append({
            "url": src.get("regular") or src.get("full"),
            "width": p.get("width"), "height": p.get("height"),
            "creator": user.get("name") or "Unsplash contributor",
            "creator_url": profile.get("html"),
            "license": "Unsplash License", "license_url": "https://unsplash.com/license",
            "landing": links.get("html"),
            "download_location": links.get("download_location"),
            "provider": "Unsplash",
            "alt": clean(p.get("alt_description") or p.get("description")),
        })
    return out


LICENSE_NAMES = {"cc0": "CC0", "pdm": "Public Domain", "by": "CC BY", "by-sa": "CC BY-SA"}


def openverse(query):
    url = "https://api.openverse.org/v1/images/?" + urllib.parse.urlencode({
        "q": query, "license": "cc0,pdm,by,by-sa", "image_type": "photo",
        "orientation": "landscape", "page_size": 10,
    })
    out = []
    for p in get_json(url, provider="Openverse").get("results", []):
        lic = p.get("license") or "by"
        name = LICENSE_NAMES.get(lic, lic.upper())
        version = p.get("license_version") or ""
        tags = " ".join(t.get("name", "") for t in (p.get("tags") or []))
        out.append({
            "url": p.get("url"),
            "width": p.get("width"), "height": p.get("height"),
            "creator": p.get("creator") or "Unknown",
            "license": (name + " " + version).strip(),
            "license_url": p.get("license_url") or "",
            "landing": p.get("foreign_landing_url") or "",
            "provider": (p.get("source") or "Openverse").title(),
            "alt": clean(p.get("title")), "tags": tags,
            "thumbnail": p.get("thumbnail"),
        })
    return out


def wikimedia(query):
    url = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({
        "action": "query", "format": "json", "generator": "search",
        "gsrnamespace": 6, "gsrsearch": query, "gsrlimit": 12,
        "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 1600,
    })
    pages = (get_json(url, provider="Wikimedia").get("query") or {}).get("pages") or {}
    out = []
    for p in pages.values():
        info = (p.get("imageinfo") or [{}])[0]
        if info.get("mime") not in (None, "image/jpeg"):
            continue
        meta = info.get("extmetadata") or {}
        def m(k):
            return clean((meta.get(k) or {}).get("value"))
        artist = m("Artist")
        if len(artist) > 90:
            first = re.split(r"(?<=\.)\s+", artist)[0]
            artist = (first if len(first) > 3 else artist[:90]).strip()
        out.append({
            "url": info.get("thumburl") or info.get("url"),
            "original_url": info.get("url"),
            "width": info.get("thumbwidth") or info.get("width"),
            "height": info.get("thumbheight") or info.get("height"),
            "creator": artist or "Wikimedia contributor",
            "license": m("LicenseShortName") or "See source",
            "license_url": m("LicenseUrl"),
            "landing": info.get("descriptionurl") or "",
            "provider": "Wikimedia Commons", "alt": clean(p.get("title", "").replace("File:", "")),
        })
    return out


def track_unsplash_download(candidate):
    """Notify Unsplash when a selected photo is used as a story cover."""
    endpoint = candidate.get("download_location")
    key = os.environ.get("UNSPLASH_ACCESS_KEY", "").strip()
    if not endpoint or not key:
        return
    try:
        get(endpoint, {"Authorization": "Client-ID " + key}, provider="Unsplash")
    except Exception as exc:
        # Tracking failures must not prevent a valid cover from being assigned.
        print("    ! Unsplash download tracking failed: %s" % exc)


# Prefer downloadable local assets; Unsplash remains a hotlinked final fallback.
PROVIDERS = [("Wikimedia", wikimedia), ("Openverse", openverse),
             ("Pexels", pexels), ("Unsplash", unsplash)]
# Pexels and Unsplash rank results by relevance themselves; the keyword score
# is only needed to filter loose matches from Openverse and Wikimedia.
RANKED_PROVIDERS = {"Pexels", "Unsplash"}
DISABLED_PROVIDERS = set()  # providers that rate-limit are skipped for the rest of this run


# --- download --------------------------------------------------------------

JUNK = ("logo", "map", "diagram", "seal", "coat of arms", "chart", "poster",
        "flag", "screenshot", "clipart", "icon", "drawing", "engraving",
        "manuscript", "book image", "book illustration", "cartoon")


def query_tokens(value):
    return {
        token for token in re.findall(r"[a-z0-9]+", str(value or "").lower())
        if len(token) > 2 and token not in STOP
    }


def photo_identity(value):
    """Normalize a source-image or landing URL so one photo is never reused."""
    raw = str(value or "").strip()
    if not raw:
        return ""
    parsed = urllib.parse.urlsplit(raw)
    return urllib.parse.urlunsplit((
        parsed.scheme.lower(), parsed.netloc.lower(),
        parsed.path.rstrip("/"), "", ""
    ))


def candidate_identity(candidate):
    """Use the actual image URL first; landing pages can share generic paths."""
    if not isinstance(candidate, dict):
        return ""
    return photo_identity(candidate.get("url") or candidate.get("landing"))


def score(c, query):
    text = " ".join(str(c.get(field) or "") for field in ("alt", "tags", "title"))
    candidate_tokens = query_tokens(text)
    return len(query_tokens(query).intersection(candidate_tokens))


def candidate_matches_query(candidate, query, provider=None):
    """Reject clearly unrelated photos, even when a provider ranks them highly."""
    metadata = clean(" ".join(
        str(candidate.get(field) or "") for field in ("alt", "tags", "title")
    ))
    # Do not assign an image when its own descriptive metadata cannot
    # substantiate a match. Provider ranking alone is not enough for news.
    if not metadata:
        return False
    tokens = query_tokens(query)
    if len(tokens) < 2:
        return False
    # Require at least two matching subject terms for every provider;
    # one shared generic word must never attach an unrelated photo.
    return score(candidate, query) >= 2


def usable(c):
    text = (c.get("alt", "") + " " + c.get("tags", "")).lower()
    if any(j in text for j in JUNK):
        return False
    if "book images" in (c.get("creator") or "").lower():
        return False
    return landscape(c)


def landscape(c):
    w, h = c.get("width") or 0, c.get("height") or 0
    return not (w and h) or w >= h * 1.2


def valid_local_cover(path):
    """Check the local asset signature, not merely whether a file exists."""
    try:
        with open(path, "rb") as image_file:
            head = image_file.read(16)
    except OSError:
        return False
    return (
        head.startswith(b"\xff\xd8\xff")
        or head.startswith(b"\x89PNG\r\n\x1a\n")
        or head.startswith((b"GIF87a", b"GIF89a"))
        or (head.startswith(b"RIFF") and head[8:12] == b"WEBP")
    )


DEADLINE = 0.0


def time_left():
    return DEADLINE <= 0 or time.time() < DEADLINE


def fetch_image(url):
    headers = {"Accept": "image/*"}
    if "staticflickr" in url:
        headers["Referer"] = "https://www.flickr.com/"
    last = None
    for attempt, wait in enumerate((0, 3, 6)):
        if wait:
            time.sleep(wait)
        if not time_left():
            raise TimeoutError("cover time budget spent")
        try:
            return get(url, headers=headers)[:MAX_BYTES]
        except urllib.error.HTTPError as exc:
            if exc.code in (401, 403, 404, 406, 410):
                raise                      # retrying a refusal only wastes time
            last = exc
        except Exception as exc:
            last = exc
    raise last or RuntimeError("download failed")


def save_cover(candidate, key):
    if not candidate.get("url") or not usable(candidate):
        return None
    try:
        raw = fetch_image(candidate["url"])
    except Exception as exc:
        # Wikimedia thumbnail hosts can reject automated requests while the
        # original upload.wikimedia.org file remains downloadable. Try that
        # licensed original before giving up on an otherwise valid result.
        original = candidate.get("original_url")
        if original and original != candidate.get("url"):
            try:
                raw = fetch_image(original)
                candidate["url"] = original
                print("    (using the original Wikimedia upload; thumbnail blocked)")
            except Exception:
                original = None
        else:
            original = None
        if not original:
            thumb = candidate.get("thumbnail")
            if not thumb:
                print("    ! download failed: %s" % exc)
                return "blocked"
            try:
                raw = get(thumb, headers={"Accept": "image/*"})[:MAX_BYTES]
                candidate["low_res"] = True
                print("    (using 600px proxy; original blocked)")
            except Exception:
                print("    ! download failed: %s" % exc)
                return "blocked"
    path = os.path.join(COVERS_DIR, key + ".jpg")
    try:
        from PIL import Image
        import io
        try:
            img = Image.open(io.BytesIO(raw)).convert("RGB")
        except (OSError, ValueError) as exc:
            # Providers can return an HTML error page or truncated bytes with a
            # successful HTTP response. Skip this candidate and keep searching;
            # one bad payload must never abort the whole cover-repair batch.
            print("    ! invalid image response; skipping candidate: %s" % exc)
            return None
        w, h = img.size
        if w < 560:
            print("    ! too small (%dx%d)" % (w, h))
            return None
        if w < 900:
            candidate["low_res"] = True
        target = 16 / 9
        if w / h > target:                      # crop sides
            nw = int(h * target)
            img = img.crop(((w - nw) // 2, 0, (w + nw) // 2, h))
        else:                                   # crop top/bottom
            nh = int(w / target)
            img = img.crop((0, (h - nh) // 2, w, (h + nh) // 2))
        img.thumbnail((1600, 900))
        img.save(path, "JPEG", quality=86, optimize=True)
    except ImportError:
        if not (candidate["url"].lower().split("?")[0].endswith((".jpg", ".jpeg"))):
            print("    ! pillow missing; skipping non-jpeg")
            return None
        with open(path, "wb") as f:
            f.write(raw)
    return path


# --- targets ---------------------------------------------------------------

def research_targets():
    out = []
    if not os.path.isdir(ARTICLES):
        return out
    for name in sorted(os.listdir(ARTICLES)):
        if not name.endswith(".md"):
            continue
        key = name[:-3]
        try:
            with open(os.path.join(ARTICLES, name), encoding="utf-8") as source:
                text = source.read()
        except OSError:
            continue
        m = re.search(r"^#\s+(.+)$", text, re.M)
        title = m.group(1).strip() if m else key
        out.append((key, title, CURATED.get(key) or keywords(title)))
    return out


def norm_title(text):
    text = html.unescape(re.sub(r"<[^>]+>", " ", str(text or ""))).lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", text)).strip()


def draft_key_from_note(note):
    """Read the immutable draft identifier attached when AutoBlog submits a story."""
    match = re.search(r"(?:^|\| )draft_key=([A-Za-z0-9_-]+)(?:\s*\||$)", str(note or ""))
    return match.group(1) if match else ""


# Never reattach old research-draft images to these stories. They require
# their own verified, story-specific cover or the branded fallback.
NO_REUSE_STORY_COVER_KEYS = {
    "story-a32b251a-b123-4df9-99e3-ee5755e5823e",  # Kenya Power token-credit plan
    "story-ab8734e3-a004-4d7a-ad98-c2b1b141c4cb",  # flu season and vaccination
    "story-bddb8220-96db-469b-b83f-49d7c654fa19",  # ceasefires, protests and factory blast
    "story-18fa5b29-95aa-4963-a9b0-7a06b246bd21",  # Wordle answer
    "story-e4ee3297-3d97-43a1-9474-08b833240109",  # Neel Nanda / Google DeepMind
    "story-3eb96372-c6a5-4ee6-a5ed-24addbf4d60e",  # central bank policy
    "story-9a95a9f8-24aa-4607-867c-56335fc04279",  # Big Tech AI returns
    "story-05cb3909-07df-4697-be21-26b2c3ca96f8",  # Nigerian truck art
    "story-972563ee-5465-45cc-b3ce-9e1f63f67f45",  # Cuba airstrike claim
    "story-c962a78f-2597-49ae-91cd-9812f19a0ec0",  # Cuba airstrike condemnation
    "story-c727c8de-55ad-4501-8bab-ed2ca0c57973",  # enterprise AI agents
    "story-3b553212-4e12-4438-a693-3d1a35b66171",  # autonomous AI workflows
    "story-0bfeb844-db56-44af-b6f7-e7a4016324f2",  # Image Comics
    "story-a517131c-087b-4d05-84c9-4f161e8b6fa4",  # wearable health monitoring
}


def reuse_research_covers(targets, manifest, only_keys=None):
    """Match submitted stories to their source drafts by ID, with title fallback for legacy rows."""
    selected = set(only_keys or [])
    article_titles = {
        item[0]: item[1] for item in research_targets()
        if not selected or item[0] in selected
    }
    by_title = {}
    for draft_key, entry in manifest.items():
        if draft_key.startswith("story-") or (selected and draft_key not in selected):
            continue
        title = norm_title(article_titles.get(draft_key) or entry.get("title") or "")
        src = os.path.join(COVERS_DIR, draft_key + ".jpg")
        # Unsplash is intentionally hotlinked; other providers need their local asset.
        asset_ok = (
            entry.get("provider") == "Unsplash"
            or os.path.isfile(src)
            or bool(external_cover_url(entry))
        )
        if title and entry.get("url") and asset_ok:
            by_title.setdefault(title, []).append((draft_key, entry, src))

    copied = 0
    for item in targets:
        key, title, _query = item[:3]
        draft_key = item[3] if len(item) > 3 else ""
        if not key.startswith("story-"):
            continue
        if key in NO_REUSE_STORY_COVER_KEYS:
            continue
        existing_story_cover = manifest.get(key) or {}
        existing_asset = os.path.join(COVERS_DIR, key + ".jpg")
        existing_is_usable = (
            bool(existing_story_cover.get("url"))
            and (existing_story_cover.get("provider") == "Unsplash"
                 or os.path.isfile(existing_asset)
                 or bool(external_cover_url(existing_story_cover)))
        )
        if existing_is_usable:
            continue
        match = None
        if draft_key and (not selected or draft_key in selected):
            entry = manifest.get(draft_key)
            if entry and entry.get("url"):
                src = os.path.join(COVERS_DIR, draft_key + ".jpg")
                if entry.get("provider") == "Unsplash" or os.path.isfile(src):
                    match = (draft_key, entry, src)
        if match is None:
            candidates = by_title.get(norm_title(title)) or []
            if len(candidates) == 1:
                match = candidates[0]
        if match is None:
            continue

        source_key, source_entry, source_path = match
        entry = dict(source_entry)
        if entry.get("provider") == "Unsplash":
            entry.pop("file", None)
        else:
            destination = os.path.join(COVERS_DIR, key + ".jpg")
            if not os.path.isfile(destination):
                shutil.copyfile(source_path, destination)
            entry["file"] = "covers/%s.jpg" % key
        entry["title"] = title
        entry["reused_from"] = source_key
        manifest[key] = entry
        copied += 1

    if copied:
        print("Reused %d research covers for matching story records." % copied)
    return copied


CATEGORY_QUERIES = {
    "Technology": "technology office computers",
    "Business": "business meeting office",
    "Arts": "art gallery exhibition",
    "Politics": "parliament building",
    "World": "world news press",
    "Sports": "stadium sports crowd",
    "Health": "hospital doctors",
    "Science": "science laboratory",
}


# Precise, editorially safe queries for stories that previously had no match.
# Use two subject-specific fallbacks, not generic category imagery.
# Targeted searches for the remaining live archive records with blank covers.
# Keep these story-specific; do not fall back to generic category stock imagery.
STORY_QUERY_HINTS = (
    ("mombasa a coastal city where heritage wildlife and the indian ocean meet", [
        "Fort Jesus Mombasa coral stone walls", "Mombasa Old Town Swahili architecture",
        "Haller Park Mombasa giraffe sanctuary", "Mombasa Marine National Park coral reef",
    ]),
    ("climate disasters expose deep response limits", [
        "climate disaster relief workers", "flood damaged communities", "wildfire aftermath homes",
    ]),
    ("cross border logistics and infrastructure gaps threaten african free trade", [
        "African cargo port containers", "East African freight train", "African border customs trucks",
    ]),
    ("vatican welcomes six month old chow chow puppy", [
        "white chow chow puppy portrait", "chow chow dog fluffy white coat",
    ]),
    ("wartime letters reveal resilience and loneliness", [
        "handwritten wartime letters archive", "British wartime correspondence letters",
    ]),
    ("wordle puzzle 2020", [
        "Wordle style letter tiles word puzzle", "five letter word game tiles",
    ]),
    ("managing website access and blocking unwanted content in google chrome", [
        "Google Chrome browser settings laptop", "Chrome website blocking browser screen",
    ]),
    ("four cyberattacks on asian banks", [
        "bank cybersecurity digital security", "financial cyberattack computer security",
    ]),
    ("legendary german born israeli photojournalist", [
        "Micha Bar Am photojournalist portrait", "Micha Bar Am Magnum photographer",
    ]),
    ("russian missile attack hits kyiv", [
        "Kyiv damaged residential buildings winter", "Kyiv emergency responders damaged city",
    ]),
    ("everton left to rue missed chances", [
        "Everton Manchester City football match", "Everton football players stadium action",
    ]),
    ("nagoya university researchers develop new method to produce and purify mrna", [
        "mRNA molecular biology laboratory research", "scientists RNA research laboratory",
    ]),
    ("jennifer lopez shares cheeky christmas gift", [
        "festive Christmas novelty socks gift", "poodle Christmas socks holiday gift",
    ]),
    ("arizona defeats duke 24 14 in the onion holiday bowl", [
        "Holiday Bowl American football stadium", "college football bowl game field",
    ]),
    ("stoke rise to second in sky bet championship", [
        "Stoke City Bristol City football match", "Stoke City Championship football action",
    ]),
    ("understanding the hidden meanings behind white and colored usb ports", [
        "USB port colors close up computer connectors", "USB A USB C ports closeup",
    ]),
    ("trump warns patience with cuba is not unlimited", [
        "Donald Trump White House press conference", "US Cuba diplomacy press briefing",
    ]),
    ("russian forces strike kyiv with missiles", [
        "Kyiv damaged apartment block winter aftermath", "Ukraine Kyiv emergency services city damage",
    ]),
    ("big tech ramps up ai capital spending", [
        "AI data center servers", "GPU server racks", "hyperscale data center",
    ]),
    ("enterprises scale autonomous ai workflows", [
        "business workflow automation", "AI workflow software", "business automation computers",
    ]),
    ("publishers weekly rounds up", [
        "children books bookshelf", "children reading books", "library children's books",
    ]),

    ("big tech infrastructure spending surges", [
        "AI data center servers", "GPU server racks", "hyperscale data center",
    ]),
    ("african nations drive regulatory reforms", [
        "medicine manufacturing", "pharmaceutical factory", "African healthcare pharmacy",
    ]),
    ("strained economics and falling referrals", [
        "newsroom journalists", "digital publishing newsroom", "newspaper printing press",
    ]),
    ("global central banks maintain monetary tightening", [
        "central bank building", "Federal Reserve building", "central bank interest rates",
    ]),
    ("tech giants ramp up capital spending", [
        "AI data center servers", "GPU computing hardware", "computer server racks",
    ]),
    ("u.s. and global energy costs rise sharply", [
        "oil refinery", "oil tanker ship", "fuel pump gas station",
    ]),
    ("global trade and supply chains face mounting pressure", [
        "container port", "cargo container ship", "freight shipping logistics",
    ]),
    ("software giants and enterprises accelerate transition", [
        "business workflow automation", "office automation computers", "industrial robot automation",
    ]),
    ("enterprise ai adoption and roi face growing pains", [
        "business data analytics", "AI office work", "enterprise computer technology",
    ]),
    ("infrastructure gaps and regulatory hurdles continue", [
        "African freight train", "African container port", "East Africa cargo logistics",
    ]),
    ("university of hawaiʻi at mānoa leads", [
        "University Hawaii Manoa campus", "disaster response emergency team", "storm disaster response",
    ]),
    ("literary experts recommend top non-fiction", [
        "nonfiction books bookshelf", "library books reading", "bookstore shelves",
    ]),
    ("haiti’s electoral council bars two former presidents", [
        "Haiti election", "Haiti parliament building", "Haiti national flag government",
    ]),
    ("analyzing the tricky word associations", [
        "word puzzle tiles", "letter association puzzle", "word game puzzle grid",
    ]),
    ("bbc podcasts reflect on tales of triumph", [
        "podcast recording studio", "podcast microphone headphones", "radio podcast studio",
    ]),
    ("understanding the common sound system setup", [
        "home stereo speakers", "audio speaker setup", "sound system speakers",
    ]),
    ("uncovering the purpose of the four colored dots", [
        "Samsung TV remote", "television remote control", "remote control colored buttons",
    ]),
    ("minnesota golden gophers eye louisiana tech", [
        "college football quarterback", "Minnesota Golden Gophers football", "American football stadium",
    ]),
    ("trump labels federal reserve america", [
        "Federal Reserve building", "United States central bank", "Federal Reserve headquarters",
    ]),
    ("food industry fueling global obesity crisis", [
        "ultra processed food", "packaged food supermarket", "processed food packaging",
    ]),
    ("new basquiat exhibition in miami", [
        "Jean Michel Basquiat exhibition", "Basquiat paintings art gallery", "contemporary art museum exhibition",
    ]),
    ("wordle #2018 unveils winter weather", [
        "word puzzle tiles", "five letter word game", "letter guessing puzzle grid",
    ]),
    ("singapore charges former nvidia customer megaspeed", [
        "Nvidia AI chips", "GPU server racks", "Singapore court building",
    ]),
    ("mumbai-based saraswat bank suspends digital services", [
        "Saraswat Bank India", "Mumbai bank building", "bank cybersecurity computer",
    ]),
    ("south african spinners aim to take controlled chaos", [
        "South African spinning motorsport", "car spinning competition", "motorsport drifting cars",
    ]),

    ("massive investments transform global power systems", [
        "wind turbines",
        "solar farm",
        "solar power station",
        "electricity transmission towers",
        "hydroelectric dam",
        "power grid infrastructure",
    ]),
    ("enterprise security and consumer privacy face", [
        "cybersecurity computer",
        "computer network security",
        "server room",
        "data center security",
        "computer security lock",
        "digital privacy",
    ]),
    ("african public health innovation and access", [
        "African healthcare workers hospital",
        "African medical clinic",
        "healthcare clinic Africa",
        "medical supplies hospital",
        "pharmacy medicines",
        "public health Africa",
    ]),
    ("ai regulation and policy affecting technology firms", [
        "AI regulation",
        "artificial intelligence policy",
        "government technology hearing",
        "AI law parliament",
    ]),
    ("global ai regulation expands", [
        "AI policy conference",
        "AI governance",
        "AI law hearing",
        "European Parliament",
        "artificial intelligence conference",
        "AI safety summit",
    ]),
    ("enterprise ai stumbles on oversight costs", ["enterprise AI", "AI business software"]),
    ("today’s wordle answer and hints", [
        "five letter word puzzle grid green yellow gray squares",
        "letter guessing game smartphone colored tiles keyboard",
        "word puzzle game letter tiles close up",
    ]),
    ("de zerbi says tottenham must spend", ["De Zerbi Tottenham", "Tottenham Hotspur"]),
    ("musalia mudavadi convenes western kenya leaders", ["Musalia Mudavadi", "Kenya politician"]),
    ("sérgio dias announces retirement", ["Sergio Dias", "Os Mutantes"]),
    ("the new york times' wordle has a homey theme", [
        "Christmas word puzzle",
        "holiday word game",
        "word puzzle tiles",
        "letter tiles puzzle",
        "crossword puzzle grid",
        "word game letter tiles",
        "scrabble letter tiles",
    ]),
    ("a horrible flu season arrives early", [
        "Fluzone vaccine extracting.jpg",
        "CDC Clinic Chief Nurse Lee Ann Jean-Louis extracting influenza vaccine",
        "influenza vaccine syringe nurse vaccination clinic",
    ]),
    ("ai integration strains newsroom independence", ["AI newsroom", "journalists artificial intelligence"]),
    ("ai monetization strategies at big tech companies", ["AI data center", "technology servers"]),
    ("central bank interest rate decisions diverge", ["central bank building", "Federal Reserve building"]),
    ("global trade and tariffs shape supply chains", ["container port", "global trade"]),
    ("enterprise ai agent investments surge", ["AI automation", "business workflow"]),
    ("media and publishing economics shift", [
        "newspaper printing press",
        "newsroom journalists",
        "publishing office",
        "editorial newsroom",
    ]),
    ("specialty therapies and utilization surges", ["pharmaceutical research", "medicine laboratory"]),
    ("african trade and infrastructure face cross-border hurdles", ["African port", "cargo logistics"]),
    ("big tech ai spending pressures cash flows", ["data center server racks", "computer server racks"]),
    ("escalating energy costs strain consumers", ["electricity power grid", "oil refinery"]),
    ("global extreme weather drives disaster response", ["flood rescue emergency response", "storm damaged buildings"]),
    ("how to block apps from using mobile data", [
        "Android phone app mobile data usage settings screen",
        "Android smartphone restrict mobile data app settings",
    ]),
    ("contentious hull equaliser earns draw with liverpool", [
        "Hull City Liverpool football match players stadium",
        "English Premier League football match stadium action",
    ]),
    ("today’s wordle answer and hints", [
        "Wordle five letter word puzzle green yellow grey tiles",
        "word guessing puzzle game letter tiles",
    ]),
    ("big tech faces revenue reckoning as ai capital spending", [
        "AI data center GPU server racks computing infrastructure",
        "hyperscale data centre servers artificial intelligence",
    ]),
    ("how long parents sleep predicts how long their children", [
        "parent child sleeping bedroom night family",
        "mother child sleeping peacefully bedroom",
    ]),
    ("big tech expands ai capital spending", [
        "AI data center GPU server racks computing infrastructure",
        "data centre servers artificial intelligence investment",
    ]),
    ("de zerbi says tottenham must spend", [
        "Roberto De Zerbi Tottenham Hotspur football manager",
        "Tottenham Hotspur football players stadium",
    ]),
    ("library and ecology center host open house", [
        "community library ecology nature centre open house",
        "public library reading room community event",
    ]),
    ("meloni waters down planned exit tax", [
        "Giorgia Meloni Italian prime minister portrait",
        "Italian parliament chamber government building",
    ]),
    ("musalia mudavadi convenes western kenya leaders", [
        "Musalia Mudavadi Kenya politician portrait",
        "Western Kenya leaders Bukhungu Stadium public meeting",
    ]),
    ("a horrible flu season arrives early", [
        "influenza flu vaccination healthcare doctor clinic",
        "flu vaccine syringe medical vaccination",
    ]),
    ("african infrastructure", ["African port cargo freight railway infrastructure", "East Africa container port logistics"]),
    ("oil prices and energy markets", ["oil refinery petroleum storage tanks", "oil production pumpjack energy industry"]),
    ("dutch court bans sale of meta smart glasses", ["Meta Ray Ban smart glasses wearable camera", "smart glasses wearable technology closeup"]),
    ("clint eastwood: the man with no name", ["Clint Eastwood actor portrait", "Clint Eastwood western film actor"]),
    ("six arrested over murder", ["Kenya police officers law enforcement", "Kenya police station exterior"]),
    ("aveva and saab partner", ["Saab shipyard shipbuilding industrial automation", "modern shipyard naval ship construction"]),
    ("ange postecoglou wins first trophy", ["Ange Postecoglou football manager portrait", "Al Nassr football trophy celebration"]),
    ("lazio wins italian super cup", ["SS Lazio football team players", "Italian football trophy celebration"]),
    ("clint eastwood ran for carmel mayor", ["Clint Eastwood Carmel mayor portrait", "Clint Eastwood Carmel California mayor"]),
    ("us homeland security orders somali refugees", ["United States immigration federal building", "US Department Homeland Security headquarters"]),
    ("sérgio dias announces retirement", ["Sergio Dias Brazilian musician Os Mutantes", "Os Mutantes Sergio Dias guitar performance"]),
    ("gallows reunite with frank carter", ["Gallows Frank Carter punk band live performance", "Frank Carter and Gallows concert"]),
    ("acca warns human judgment", ["accountants financial analysis office computers", "artificial intelligence finance data analysis"]),
    ("wordle puzzle 2010", ["five letter word puzzle letter tiles", "word guessing puzzle game letters"]),
    ("barcelona rejects massive bid for yamal", ["Lamine Yamal FC Barcelona football", "FC Barcelona football stadium players"]),
    ("how to adjust your apple watch vibration", ["Apple Watch smartwatch closeup wrist", "smartwatch digital watch on wrist"]),
    ("venezuela’s rodríguez announces pardons", ["Venezuela National Assembly building Caracas", "Venezuela government building national flag"]),

    # Targeted recovery for stories still missing verified covers.
    ("nigerian data centres form coalition", ["Central bank nigeria building", "Central Bank of Nigeria headquarters Abuja"]),
    ("organized prostate cancer testing", ["MRI Scanner", "MRI scanner hospital"]),
    ("enterprise ai agents face severe", ["Datacenter Server Racks", "Rear of rack at NERSC data center"]),
    ("legendary french automotive designer paul bracq", ["Mercedes-Benz 230 SL Pagoda W113 (12443399563)", "Mercedes Benz 230SL", "Paul Bracq Mercedes Pagoda"]),
    ("africa moves to reduce import dependence", ["Womans.jpg women working in medical factory Egypt", "Egypt medical factory women manufacturing", "African pharmaceutical manufacturing"]),
    ("somalis fear impact of trump", ["Somali shilling money changer Mogadishu", "Somali remittance money transfer"]),
    ("scientists uncover natural safety mechanisms", ["Researchers in laboratory (1).jpg National Cancer Institute", "cancer research scientists microscope laboratory", "cancer immunotherapy laboratory research"]),
    ("patent cliffs and regulatory pressures", ["Sentiss Pharma's manufacturing Plant", "Sentiss Pharma manufacturing plant", "pharmaceutical factory production"]),
    ("big tech faces mounting pressure to prove returns", ["Datacenter Server Racks (22370909788)", "Datacenter.jpg rack computers", "rack of computers datacenter"]),
    ("media and publishing economics face severe", ["Al Jazeera English Newsroom", "newsroom television studio"]),
    ("ai-accelerated cyberattacks and regulatory pressures", ["Cyberport Network Operations Centre", "SOC Security Monitors", "security operations center monitors", "Eagle Resolve 25 cyber security training"]),
    ("global central banks accelerate rate hikes", ["European Central Bank building Frankfurt", "European Central Bank headquarters"]),
    ("enterprise ai adoption shifts toward production scale", ["Rack with varoius servers", "server rack data center computers"]),
    ("big tech faces mounting scrutiny and cash constraints", ["PDC server room Stockholm", "Stockholm server room computer center"]),
    ("commuter’s canvas project documents generations", ["Nigerian hand painted truck art", "Nigeria decorated lorry art"]),
    ("exploring the hits charts and cultural milestones", ["Carlos Vives en concierto", "Colombian singer Carlos Vives in Concert", "Alejandro Fernandez en concierto"]),
    ("premier league season struggles for consistency", ["Premier League football match players", "Manchester City football team"]),
    ("trades union congress warns government", ["Paul Nowak at the TUC", "TUC Deputy General Secretary Paul Nowak"]),
    ("changing weather and intensifying droughts", ["Camels in North Horr", "North Kenya camel herd watering place"]),
    ("holiday classics dominate billboard hot 100", ["Mariah Carey GMA Fly Like a Bird 2005", "Mariah Carey GMA 2005", "Mariah Carey Live"]),
    ("meta discloses over $100 million annual spend on news licensing", ["2010 newspaper press Bulawayo Zimbabwe", "newspaper press Bulawayo", "newspaper printing press Zimbabwe"]),
    ("enterprise ai adoption accelerates across global markets", ["AI Roundtable in Lausanne", "AI roundtable Lausanne", "artificial intelligence research institute office"]),
    ("big tech faces mounting pressure to prove returns on record ai capital spending", ["Dcentre racks.jpg", "Macquarie Telecom data center server racks", "managed server racks Sydney data centre"]),
    ("exploring the hits charts and cultural milestones defining the year in latin music", ["Jerry Rivera Concierto Chile 2", "Jerry Rivera live concert", "Puerto Rican salsa singer concert"]),
    ("african public health innovation and access", ["Pharma-mischmaschinen.jpg pharmaceutical manufacturing plant", "Pharmaceutical Factory.jpg medicine manufacturing", "pharmaceutical production machinery"]),
    ("global specialty pharmacy and drug spending surge", ["Pharma-production.jpg", "pharmaceutical packaging room", "medicine production packaging line"]),
    ("global climate disasters prompt emergency funding", ["RAF Delivers Aid to Flood Hit Pakistan MOD 45151688", "flood relief logistics humanitarian aid cargo aircraft"]),
    ("global specialty pharmacy and drug spending surge", ["Pharma-production.jpg pharmaceutical packaging room", "pharmaceutical production packaging line", "medicine packaging factory"]),
    ("big tech faces mounting pressure over capital spending and artificial intelligence software revenue growth", ["Custom Designed Server Boards.jpg Facebook Oregon data center", "Intel Free Press Custom Designed Server Boards", "Facebook data center server boards"]),
    ("central banks signal diverging paths on monetary policy", ["ECB building October 2012.jpg", "Eurotower European Central Bank headquarters Frankfurt"]),
    ("big tech faces mounting pressure to prove returns on record ai capital spending", ["Dcentre racks.jpg Macquarie Telecom data center Sydney", "managed server racks data center"]),
    ("global trade and regulatory pressures reshape artificial intelligence infrastructure", ["Wikimedia racks ULSFO 2013 06 06 10", "Wikimedia servers ULSFO data center racks"]),
    ("exploring the hits charts and cultural milestones defining the year in latin music", ["Carlos Vives en concierto", "Colombian singer Carlos Vives concert", "Jerry Rivera Concierto Chile 2"]),
    ("competition authority asked to probe kenya power", ["PrepaymentMeter.jpg", "electricity prepayment meter and tokens", "Kenya prepaid electricity token meter"]),
    ("holiday ceasefires mass protests and a deadly factory blast", ["Barič explosion from 30km away", "Barič explosion December 2026 Serbia", "2026 Barič factory explosion"]),
    ("today's wordle answer and hints", ["Wooden srcabble tiles.jpg", "wooden Scrabble letter tiles"]),
    ("image comics reassesses 2026 standouts", ["1976 San Diego Comic book convention.jpg", "Alan Light 1976 San Diego Comic Convention.jpg"]),
    ("harvesting human motion to power wearable health monitoring", ["A small sensor, worn on the hip (DLR d41bb97e).jpg", "DLR wearable hip activity sensor"]),
    ("crypto mogul's plan for private enclave on nevis", ["Nevis Aerial.jpg", "Nevis island aerial view Aaron Vos"]),
    ("google deepmind researcher neel nanda resigns", ["Google-Deep Mind headquarters in London, 6 Pancras Square.jpg", "Google DeepMind headquarters London"]),
    ("enterprise ai agent investments surge as workflow automation demands challenge legacy systems", ["Rack with varoius servers.jpg", "Aaron Hall server rack data center"]),
    ("enterprises scale autonomous ai workflows in 2026", ["AutomatedManufacturingResearchFacility 029.jpg", "NIST automated manufacturing research facility computer"]),
    ("publishers weekly rounds up 2026", ["Children's books, Orkney Library, Kirkwall.jpg", "children's bookshelf Orkney Library"]),
    # No generic location photo for alleged military events without event-specific verification.
    ("united states launches airstrikes on havana", []),
    ("global trade and regulatory pressures reshape artificial intelligence infrastructure", ["Wikimedia racks ULSFO 2013 06 06 10", "Wikimedia servers being racked San Francisco", "data centre server racks Wikimedia"]),
    ("renewable energy investment surges as grid reliability", ["Battery energy storage Auchteraw", "battery energy storage facility"]),
    ("global trade tariffs and supply chains face renewed turmoil", ["Container port (1)", "container port shipping containers"]),
    ("african customs leaders and trade corridors address", ["Mombasa Port", "Port of Mombasa Kenya"]),
    ("african leaders join global condemnation", []),
    ("global specialty drug spending surges", ["Pharmaceutical Factory", "pharmaceutical manufacturing factory"]),
    ("tech giants spend millions on publisher licensing deals", ["Web-fed offset press printing newspapers", "printing press newspaper production", "newspaper printing press"]),
    ("big tech faces mounting investor pressure to prove sustainable returns", ["Datacenter Server Racks", "server racks data center"]),
    ("global technology firms face new compliance pressures", ["European Parliament technology regulation", "technology policy government hearing"]),
    ("global renewable energy investment and grid modernization", ["Wind turbine and solar farm", "solar farm wind turbine"]),
    ("global risk analytics market surges", ["SOC Security Monitors", "security operations center monitors", "Cyberport Network Operations Centre"]),
    ("big tech ai spending surges past advertising revenues", ["CSIRO ScienceImage 2042 A row of computer servers in a server rack", "CSIRO server racks", "GPU computing infrastructure"]),
    ("copyright offices and courts face surging ai licensing", ["US Supreme Court building", "United States Supreme Court"]),
    ("u.s. crude output hits record high", ["crude oil pumpjack production", "oil refinery crude oil storage"]),
    ("global climate disasters drive economic losses", ["Severe floods in the Horn of Africa Copernicus", "Copernicus Garissa floods", "climate disaster damaged infrastructure", "flood damaged infrastructure climate"]),
    ("u.s. energy information administration raises", ["Brent crude oil pumpjack", "crude oil refinery oil production"]),
)

 
PLACEHOLDER_HEADLINES = {
    "headline", "title", "untitled", "untitled draft", "draft",
    "new story", "article", "coming soon",
}


def is_placeholder_headline(title):
    return norm_title(title) in PLACEHOLDER_HEADLINES


def story_html_headline(story_id):
    """Use the rendered story H1 when the database row still has placeholder copy."""
    path = os.path.join(SITE_DIR, "stories", str(story_id) + ".html")
    try:
        with open(path, encoding="utf-8") as story_file:
            source = story_file.read()
    except OSError:
        return ""
    match = re.search(r"<h1\b[^>]*>(.*?)</h1>", source, re.I | re.S)
    return clean(match.group(1)) if match else ""


def story_query(title, category):
    """Prefer a subject-specific query; never assign a random photo to a placeholder headline."""
    if is_placeholder_headline(title):
        return []
    low = re.sub(r"[^a-z0-9]+", " ", (title or "").lower()).strip()
    for phrase, queries in STORY_QUERY_HINTS:
        normalized_phrase = re.sub(r"[^a-z0-9]+", " ", phrase.lower()).strip()
        if normalized_phrase and normalized_phrase in low:
            return list(queries)
    if "tourism" in low or "safari" in low:
        return ["Kenya safari"]
    if re.search(r"\bpress\b", low) or "communications" in low or " pr " in " " + low + " ":
        return ["press conference journalists"]
    primary = keywords(title)
    if primary and primary.strip():
        return [primary]
    # Only use a category query when the story has no usable headline.
    category_key = (category or "").strip().title()
    fallback = CATEGORY_QUERIES.get(category_key)
    return [fallback] if fallback else []


def story_targets(url, anon, only_keys=None, verify_existing=True):
    if not (url and anon):
        return []
    rows = []
    try:
        # Read every page; the old limit=40 silently skipped older published stories.
        page_size = 1000
        offset = 0
        while True:
            page = get_json(
                url + "/rest/v1/published_briefs?select=id,title,category,cover_url,published_at"
                "&order=published_at.desc&limit=%d&offset=%d" % (page_size, offset),
                {"apikey": anon, "Authorization": "Bearer " + anon})
            if not isinstance(page, list) or not page:
                break
            rows.extend(page)
            if len(page) < page_size:
                break
            offset += page_size
    except Exception as exc:
        print("  published_briefs unavailable (%s); covering research drafts only." % exc)
    # Read AutoBlog's stable draft_key marker from the private stories table.
    # The public view omits editor_note, so headline changes cannot break matching.
    service = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    if service:
        try:
            headers = supabase_headers(service)
            offset = 0
            while True:
                autoblog = get_json(
                    url + "/rest/v1/stories?select=id,title,category,cover_url,editor_note"
                    "&editor_note=like.*IRONTEAL_AUTOBLOG_V1*&order=created_at.desc"
                    "&limit=1000&offset=%d" % offset,
                    headers)
                if not isinstance(autoblog, list) or not autoblog:
                    break
                by_id = {str(row.get("id")): row for row in rows if isinstance(row, dict)}
                for private_row in autoblog:
                    if not isinstance(private_row, dict):
                        continue
                    sid = str(private_row.get("id"))
                    if sid in by_id:
                        # Keep public-view fields while enriching with the private draft key.
                        by_id[sid]["editor_note"] = private_row.get("editor_note")
                    else:
                        rows.append(private_row)
                        by_id[sid] = private_row
                if len(autoblog) < 1000:
                    break
                offset += 1000
        except Exception as exc:
            print("  AutoBlog story metadata unavailable (%s)." % exc)

        # Include every story status with a blank cover, not only the public
        # archive and submitted/approved queue. Cover assignment is independent
        # of editorial approval and must never change a story's status.
        try:
            seen = {str(r.get("id")) for r in rows if isinstance(r, dict)}
            offset = 0
            while True:
                missing = get_json(
                    url + "/rest/v1/stories?select=id,title,category,cover_url,editor_note"
                    "&or=(cover_url.is.null,cover_url.eq.)&order=created_at.desc"
                    "&limit=1000&offset=%d" % offset,
                    headers)
                if not isinstance(missing, list) or not missing:
                    break
                rows += [r for r in missing
                         if isinstance(r, dict) and str(r.get("id")) not in seen]
                seen.update(str(r.get("id")) for r in missing if isinstance(r, dict))
                if len(missing) < 1000:
                    break
                offset += 1000
        except Exception as exc:
            print("  stories missing covers unavailable (%s)." % exc)
    # Detect duplicate assignments in the live database as well as in covers.json.
    # The manifest can be correct while two story rows still point at the same
    # image (for example, after an earlier partial patch). Preserve the newest
    # row's image and queue later rows for a fresh, story-matched replacement.
    live_cover_owners = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("id") is None:
            continue
        current = str(row.get("cover_url") or "").strip()
        if not current.startswith(("https://", "http://")):
            continue
        parsed = urllib.parse.urlsplit(current)
        identity = urllib.parse.urlunsplit((
            parsed.scheme.lower(), parsed.netloc.lower(), parsed.path.rstrip("/"), "", ""
        ))
        key = "story-" + str(row["id"])
        if identity in live_cover_owners:
            BROKEN_STORY_COVER_KEYS.add(key)
            print("  Duplicate live cover URL: %s shares an image with %s; scheduling replacement." % (
                key, live_cover_owners[identity]
            ))
        else:
            live_cover_owners[identity] = key

    targets = []
    # Check every published/story cover URL, not just the newest page. Use a
    # bounded worker pool so a full archive audit fits the recovery time budget.
    selected = set(only_keys or [])
    cover_checks = [
        ("story-" + str(row.get("id")), str(row.get("cover_url") or "").strip())
        for row in rows if verify_existing
        and isinstance(row, dict) and row.get("id") is not None
        and (
            not selected
            or "story-" + str(row.get("id")) in selected
            or draft_key_from_note(row.get("editor_note")) in selected
        )
        and str(row.get("cover_url") or "").strip().startswith(("https://", "http://"))
    ]

    def check_cover(item):
        key, current_url = item
        try:
            verify_public_cover(current_url, timeout=6)
            return key, True
        except Exception:
            return key, False

    with ThreadPoolExecutor(max_workers=12) as pool:
        for checked_key, is_valid in pool.map(check_cover, cover_checks):
            if is_valid:
                VALID_EXISTING_STORY_COVER_KEYS.add(checked_key)
            else:
                BROKEN_STORY_COVER_KEYS.add(checked_key)
    for row in rows:
        if not isinstance(row, dict) or row.get("id") is None:
            continue
        title = clean(row.get("title") or "")
        if is_placeholder_headline(title):
            title = story_html_headline(row["id"]) or title
        targets.append((
            "story-" + str(row["id"]),
            title,
            story_query(title, row.get("category")),
            draft_key_from_note(row.get("editor_note")),
        ))
    return targets


def verify_public_cover(url, timeout=TIMEOUT):
    """Confirm a cover URL serves actual image bytes, allowing CDN propagation."""
    last_error = None
    for attempt in range(4):
        request = urllib.request.Request(
            url, headers={"User-Agent": UA, "Range": "bytes=0-1"}
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                content_type = str(response.headers.get("Content-Type", "")).lower()
                first_byte = response.read(1)
                if response.status in (200, 206) and content_type.startswith("image/") and first_byte:
                    return
                last_error = RuntimeError("HTTP %s with content type %s or empty image body" % (
                    response.status, content_type or "unknown"))
        except Exception as exc:
            last_error = exc
        if attempt < 3:
            time.sleep(2 * (attempt + 1))
    raise RuntimeError("public cover URL is not yet a reachable image after CDN retries: %s" % last_error)


def duplicate_story_cover_keys(manifest):
    """Return later story keys that reuse another story's same source photo."""
    owners = {}
    duplicates = set()
    for key, entry in sorted(manifest.items()):
        if not key.startswith("story-") or not isinstance(entry, dict):
            continue
        # The image URL identifies the photo. Wikimedia landing URLs share
        # the generic /w/index.php path, so using them creates false duplicates.
        raw_identity = str(entry.get("url") or entry.get("landing") or "").strip()
        if not raw_identity:
            continue
        parsed = urllib.parse.urlsplit(raw_identity)
        identity = urllib.parse.urlunsplit((
            parsed.scheme.lower(), parsed.netloc.lower(),
            parsed.path.rstrip("/"), "", ""
        ))
        if identity in owners:
            duplicates.add(key)
        else:
            owners[identity] = key
    return duplicates


def existing_cover_is_available(key, manifest, patch_only=False):
    """A verified live cover remains available even if it predates covers.json.

    In patch-only mode the script must not demand a new manifest entry for a
    story whose current database cover URL has already passed live image checks.
    """
    entry = manifest.get(key) or {}
    return bool(entry.get("url")) or (
        patch_only and key in VALID_EXISTING_STORY_COVER_KEYS
    )


def story_cover_metadata(entry):
    """Map audited manifest attribution into the story's public cover metadata."""
    if not isinstance(entry, dict):
        return {}
    fields = {
        "cover_alt_text": "alt",
        "cover_creator": "creator",
        "cover_creator_url": "creator_url",
        "cover_license": "license",
        "cover_license_url": "license_url",
        "cover_source_url": "landing",
        "cover_provider": "provider",
        "cover_attribution": "attribution",
    }
    payload = {}
    for column, source in fields.items():
        value = str(entry.get(source) or "").strip()
        if value:
            payload[column] = value
    return payload


def external_cover_url(entry):
    """Return a directly hosted, licence-attributed image URL when no local copy exists."""
    if not isinstance(entry, dict):
        return ""
    if not all(str(entry.get(field) or "").strip() for field in ("creator", "license", "landing", "provider")):
        return ""
    candidate = str(entry.get("original_url") or entry.get("url") or "").strip()
    parsed = urllib.parse.urlsplit(candidate)
    return candidate if parsed.scheme == "https" and parsed.netloc else ""


def public_cover_url(entry, site_url):
    if not isinstance(entry, dict):
        return ""
    # Prefer the site's verified local copy for every provider, including
    # Unsplash. External URLs remain attribution/source metadata and a fallback
    # only when a local asset could not be created.
    if entry.get("file"):
        return (
            site_url.rstrip("/") + "/" + str(entry["file"]) + "?v=" +
            urllib.parse.quote(str(entry.get("fetched") or "1"), safe="")
        )
    if entry.get("provider") == "Unsplash":
        return str(entry.get("url") or "")
    return external_cover_url(entry)


def cover_needs_refresh(key, manifest, covers_dir, force=False, duplicate_keys=None, verify_existing=True):
    """Retry missing, corrupt, low-resolution, and duplicated story covers.

    All providers are served from local files when a verified copy exists.
    An external URL is retained only as a fallback when localization failed.
    """
    if force or key not in manifest:
        return True
    if key in (duplicate_keys or set()):
        return True
    entry = manifest.get(key) or {}
    # Replace generic images assigned while the story title was still a placeholder.
    if is_placeholder_headline(entry.get("title") or ""):
        return True
    if not entry.get("url"):
        return True
    if entry.get("provider") == "Unsplash":
        return False
    local_path = os.path.join(covers_dir, key + ".jpg")
    if valid_local_cover(local_path):
        return bool(entry.get("low_res"))
    # A directly hosted Wikimedia/Openverse image is acceptable when its
    # creator, licence and source landing page are recorded and the URL serves
    # real image bytes. This avoids broken CDN copies while retaining credit.
    external = external_cover_url(entry)
    if external:
        if not verify_existing:
            return bool(entry.get("low_res"))
        try:
            verify_public_cover(external, timeout=6)
            return bool(entry.get("low_res"))
        except Exception:
            pass
    return True


# --- main ------------------------------------------------------------------

def load_manifest():
    try:
        with open(MANIFEST, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def main():
    global SITE_DIR, ARTICLES, COVERS_DIR, MANIFEST
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--max", type=int, default=20, help="max new covers per run")
    ap.add_argument("--force", action="store_true", help="refetch existing covers")
    ap.add_argument("--repair-existing", action="store_true",
                    help="replace only duplicate or broken existing story cover URLs")
    ap.add_argument("--skip-existing-cover-verification", action="store_true",
                    help="do not re-probe every already assigned image; the live browser audit checks the archive separately")
    ap.add_argument("--only", default="", help="comma-separated keys to refresh (with --force)")
    ap.add_argument("--patch-only", action="store_true",
                    help="set missing cover_url values from covers.json without downloading new covers")
    ap.add_argument("--defer-db-patch", action="store_true",
                    help="prepare cover assets and manifest but defer story-row updates until after deployment")
    ap.add_argument("--dry-run", action="store_true",
                    help="preview cover choices without writing files, manifest, or Supabase rows")
    ap.add_argument("--budget", type=int, default=0,
                    help="stop looking for new covers after this many seconds (0 = no limit)")
    ap.add_argument("--report", default="",
                    help="write a machine-readable cover assignment report to this path")
    ap.add_argument("--site-dir", default=SITE_DIR)
    args = ap.parse_args()

    global DEADLINE
    if args.budget > 0:
        DEADLINE = time.time() + args.budget

    SITE_DIR = os.path.abspath(args.site_dir)
    ARTICLES = os.path.join(SITE_DIR, "research-kit", "articles")
    COVERS_DIR = os.path.join(SITE_DIR, "covers")
    MANIFEST = os.path.join(SITE_DIR, "covers.json")
    if not args.dry_run:
        os.makedirs(COVERS_DIR, exist_ok=True)

    BROKEN_STORY_COVER_KEYS.clear()
    VALID_EXISTING_STORY_COVER_KEYS.clear()
    manifest = load_manifest()
    site_url = os.environ.get("SITE_BASE_URL", DEFAULT_SITE).rstrip("/")
    db_url, anon = read_project_config()
    service = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()

    # Published stories come first so the per-run --max quota always covers
    # live articles before research drafts.
    only = {k.strip() for k in args.only.split(",") if k.strip()}
    targets = story_targets(
        db_url, anon, only_keys=only or None,
        verify_existing=not args.skip_existing_cover_verification,
    ) + research_targets()
    if not args.dry_run:
        reuse_research_covers(targets, manifest, only_keys=only or None)
    else:
        print("DRY RUN: cover files, manifest, and Supabase rows will not be changed.")

    duplicate_keys = duplicate_story_cover_keys(manifest)
    repair_keys = duplicate_keys | BROKEN_STORY_COVER_KEYS
    if duplicate_keys:
        print("Duplicate story covers detected: %d; attempting safe replacements." % len(duplicate_keys))
    if BROKEN_STORY_COVER_KEYS:
        print("Broken existing story cover URLs detected: %d; attempting safe replacements." % len(BROKEN_STORY_COVER_KEYS))

    def needs(key):
        return cover_needs_refresh(
            key, manifest, COVERS_DIR, force=args.force,
            duplicate_keys=repair_keys,
            verify_existing=not args.skip_existing_cover_verification,
        )

    todo = [(item[0], item[1], item[2]) for item in targets
            if (not only or item[0] in only) and needs(item[0])]
    if args.patch_only:
        todo = []
    used = {
        identity
        for k, c in manifest.items() if k not in only and isinstance(c, dict)
        for identity in (candidate_identity(c),)
        if identity
    }
    print("%d targets, %d need a cover." % (len(targets), len(todo)))

    fetched = 0
    for key, title, query in todo:
        if fetched >= args.max:
            print("Reached --max %d; stopping." % args.max)
            break
        if not time_left():
            print("Cover time budget spent; stories keep their branded fallback image.")
            break
        queries = query if isinstance(query, list) else [query]
        print("- %s  [%s]" % (key, " | ".join(queries)))
        chosen = None
        for q in queries:
            if not time_left():
                break
            for name, fn in PROVIDERS:
                if not time_left():
                    break
                if name in DISABLED_PROVIDERS:
                    continue
                try:
                    candidates = fn(q)
                except urllib.error.HTTPError as exc:
                    if exc.code == 429:
                        DISABLED_PROVIDERS.add(name)
                        print("    %s rate-limited; skipping it for the rest of this run." % name)
                    elif exc.code in (401, 403, 404, 406, 410):
                        DISABLED_PROVIDERS.add(name)
                        print("    %s returned HTTP %s; disabling it for the rest of this run." % (name, exc.code))
                    else:
                        print("    %s: %s" % (name, exc))
                    continue
                except Exception as exc:
                    print("    %s: %s" % (name, exc))
                    continue
                if candidates and not any(
                    usable(candidate) and candidate_matches_query(candidate, q, name)
                    for candidate in candidates
                ):
                    print("    %s: nothing relevant to this story" % name)
                    continue
                for c in sorted(candidates, key=lambda x: score(x, q), reverse=True):
                    if not usable(c) or not candidate_matches_query(c, q, name):
                        continue
                    candidate_id = photo_identity(c.get("url") or c.get("landing"))
                    if candidate_id and candidate_id in used:
                        continue
                    if name == "Unsplash":
                        result = c.get("url") if usable(c) else None
                        if result and not args.dry_run:
                            track_unsplash_download(c)
                    elif args.dry_run:
                        result = c.get("url") if usable(c) else None
                    else:
                        result = save_cover(c, key)
                    if result == "blocked":
                        print("    (%s is refusing downloads; next provider)" % name)
                        break
                    if result:
                        c["query"] = q
                        c["fetched"] = date.today().isoformat()
                        if name != "Unsplash":
                            c["file"] = "covers/%s.jpg" % key
                        else:
                            c.pop("file", None)
                        c["alt"] = c.get("alt") or title
                        c["title"] = title
                        manifest[key] = c
                        # A verified replacement supersedes the broken URL found
                        # during the archive audit.
                        BROKEN_STORY_COVER_KEYS.discard(key)
                        if candidate_id:
                            used.add(candidate_id)
                        chosen = c
                        break
                if chosen:
                    print("    %s: %s (%s)" % (name, c["creator"], c["license"]))
                    break
                time.sleep(0.4)
            if chosen:
                break
            if q != queries[-1]:
                print("    no suitable match; trying the relevant category query.")
        if not chosen:
            print("    no suitable photo found; will retry next run.")
        else:
            fetched += 1
        time.sleep(1)

    if not args.dry_run:
        with open(MANIFEST, "w", encoding="utf-8") as f:
            json.dump(dict(sorted(manifest.items())), f, indent=2, ensure_ascii=False)
            f.write("\n")
        print("covers.json now tracks %d covers." % len(manifest))
    else:
        print("DRY RUN complete: no files or database rows were written.")

    patch_errors = []
    patched = 0
    already_assigned = 0
    if service and db_url and not args.dry_run and not args.defer_db_patch:
        # Only patch stories actually considered in this run. Existing cover URLs
        # are preserved unless --force was explicitly requested.
        selected_titles = {
            norm_title(title) for key, title, _query in research_targets()
            if key in only
        }
        target_keys = {
            item[0] for item in targets
            if item[0].startswith("story-") and (
                not only or item[0] in only
                or (len(item) > 3 and item[3] in only)
                or norm_title(item[1]) in selected_titles
            )
        }
        # Read the published-story cover state in one request. The previous
        # per-story GET plus per-story image verification made a no-op repair
        # pass take several minutes across the full archive.
        try:
            existing_rows = get_json(
                "%s/rest/v1/stories?select=id,title,cover_url&limit=5000" % db_url,
                supabase_headers(service),
            )
            if not isinstance(existing_rows, list):
                raise RuntimeError("Supabase returned an unexpected cover-state response")
            existing_by_id = {
                str(row.get("id")): row for row in existing_rows
                if isinstance(row, dict) and row.get("id")
            }
        except Exception as exc:
            existing_by_id = {}
            patch_errors.append("could not load existing cover URLs in one batch: %s" % exc)

        for key in sorted(target_keys):
            cover = manifest.get(key)
            if not cover:
                continue
            sid = key[len("story-"):]
            cover_url = public_cover_url(cover, site_url)
            if not cover_url:
                continue
            query = "id=eq.%s" % urllib.parse.quote(sid)
            replace_existing = args.repair_existing and key in repair_keys
            url = "%s/rest/v1/stories?%s" % (db_url, query)
            try:
                existing = existing_by_id.get(sid)
                if not existing:
                    raise RuntimeError("story row was not found in the stories table")
                current_cover_url = str(existing.get("cover_url") or "").strip()
                current_title = norm_title(existing.get("title") or "")
                manifest_title = norm_title(cover.get("title") or "")
                sync_existing = bool(
                    current_cover_url and current_cover_url != cover_url
                    and manifest_title and current_title == manifest_title
                )
                if not args.force and not replace_existing and not sync_existing and current_cover_url:
                    already_assigned += 1
                    continue

                # Only verify an asset when a database change is actually needed.
                try:
                    verify_public_cover(cover_url)
                except Exception as exc:
                    message = "cover asset for %s was not verified after deployment: %s" % (sid, exc)
                    patch_errors.append(message)
                    print("  ! " + message)
                    continue

                if not args.force and not replace_existing and not sync_existing:
                    query += "&or=(cover_url.is.null,cover_url.eq.)"
                    url = "%s/rest/v1/stories?%s" % (db_url, query)
                headers = supabase_headers(service)
                response = get(url, {**headers,
                          "Content-Type": "application/json", "Prefer": "return=representation"},
                    data=json.dumps({"cover_url": cover_url, **story_cover_metadata(cover)}).encode(),
                    method="PATCH")
                updated = json.loads(response.decode("utf-8") or "[]")
                if not isinstance(updated, list) or not updated:
                    raise RuntimeError("database returned no updated story row")
                patched += len(updated)
                existing_by_id[sid].update({"cover_url": cover_url, **story_cover_metadata(cover)})
                BROKEN_STORY_COVER_KEYS.discard(key)
            except Exception as exc:
                message = "could not confirm cover_url for %s: %s" % (sid, exc)
                patch_errors.append(message)
                print("  ! " + message)
        print("Confirmed cover_url updates on %d story rows." % patched)
    elif not args.dry_run and not args.defer_db_patch and any(item[0].startswith("story-") for item in targets):
        patch_errors.append("Live story covers were found, but Supabase write credentials or project URL are unavailable.")

    story_targets_list = [
        (item[0], item[1], item[2]) for item in targets
        if item[0].startswith("story-") and (
            not only or item[0] in only or (len(item) > 3 and item[3] in only) or norm_title(item[1]) in {
                norm_title(title) for draft_key, title, _query in research_targets()
                if draft_key in only
            }
        )
    ]
    remaining_duplicates = duplicate_story_cover_keys(manifest)
    unresolved = [
        {"story_id": key[len("story-"):], "key": key, "title": title,
         "reason": (
             "The same source photo is assigned to another story; no replacement was found."
             if key in remaining_duplicates
             else "The existing cover URL failed live image verification; no replacement was found."
             if key in BROKEN_STORY_COVER_KEYS
             else "No suitable licence-attributed cover was found or assigned."
         )}
        for key, title, _query in story_targets_list
        if not existing_cover_is_available(key, manifest, patch_only=args.patch_only)
        or key in remaining_duplicates or key in BROKEN_STORY_COVER_KEYS
    ]
    report = {
        "generated": date.today().isoformat(),
        "stories_checked": len(story_targets_list),
        "covers_assigned_or_available": len(story_targets_list) - len(unresolved),
        "unresolved_count": len(unresolved),
        "duplicate_story_cover_count": len(remaining_duplicates),
        "broken_existing_cover_count": len(BROKEN_STORY_COVER_KEYS),
        "duplicate_story_cover_keys": sorted(remaining_duplicates),
        "database_updates_confirmed": patched,
        "database_already_assigned": already_assigned,
        "database_update_errors": patch_errors,
        "unresolved": unresolved,
        "dry_run": bool(args.dry_run),
        "database_patch_deferred": bool(args.defer_db_patch),
    }
    report_path = args.report.strip()
    if report_path:
        os.makedirs(os.path.dirname(os.path.abspath(report_path)), exist_ok=True)
        with open(report_path, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2, ensure_ascii=False)
            f.write("\n")
    print("COVER ASSIGNMENT SUMMARY: %d/%d story covers available; %d unresolved; %d database updates confirmed; %d already assigned." % (
        report["covers_assigned_or_available"], report["stories_checked"],
        report["unresolved_count"], patched, already_assigned))
    for item in unresolved:
        print("COVER UNRESOLVED: %s — %s (%s)" % (
            item["key"], item["title"], item["reason"]
        ))
    for error in patch_errors:
        print("COVER ASSIGNMENT ERROR: " + error)
    return 1 if patch_errors else 0


if __name__ == "__main__":
    sys.exit(main())
