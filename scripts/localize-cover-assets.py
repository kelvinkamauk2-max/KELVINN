#!/usr/bin/env python3
"""Copy licensed external story-cover images into the site's own covers/ directory.

This avoids third-party hotlink/rate-limit failures on article hero images while
preserving the original source, attribution, licence and landing-page metadata.
The cover workflow runs this after candidate discovery and before publishing the
manifest, then its normal patch-only step updates Supabase after Cloudflare serves
the new local files.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import io
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from urllib.error import HTTPError
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = ROOT / "covers.json"
COVERS_DIR = ROOT / "covers"
MAX_BYTES = 25 * 1024 * 1024
MAX_DIMENSIONS = (1600, 1200)
TIMEOUT_SECONDS = 25
MAX_DOWNLOADS = 200
USER_AGENT = "IronTealCoverLocalizer/1.0 (licensed editorial cover assets)"

# The first automated discovery pass can return no candidates when an image
# provider rate-limits or its relevance filter rejects the results. Seed missing
# audited story IDs from Wikimedia Commons' own file search, retrieving each
# file's creator and licence metadata from the file page before downloading.
STORY_COMMONS_QUERIES = {
    "story-cb6a81e6-50c4-49e5-8b57-647639e171f9": "Iran Tehran city skyline",
    "story-548e87e0-366c-4811-85ac-e4bb6512365e": "African seaport container terminal",
    "story-9df800ce-aa04-4178-9af1-074eac1ac989": "bird flying sky wildlife",
    "story-d4fbb8a3-2713-4eaa-87f2-aca3e9c61fa9": "smartphone online safety teen social media",
    "story-b3498b19-53f0-4d94-9912-6c507a025f92": "artificial intelligence chatbot laptop privacy data",
    "story-d07e6615-f433-4825-8a83-4985795245eb": "United States medical debt healthcare costs Senate hearing",
    "story-23684dd8-5827-4301-879a-71931de18f72": "renewable energy solar wind power grid infrastructure",
    "story-89fea63c-531d-46b0-b22d-04afe6990fa3": "Havana Cuba damaged buildings",
    "story-0375e180-5e8f-4965-af7b-876dcbc40e38": "cholesterol medical laboratory scientist microscope",
    "story-1ed52e76-3556-451e-b56b-300d84752cbe": "Everton football player Dominic Calvert Lewin",
    "story-aa5c874c-2303-4008-9da6-56b6f5777c46": "wooden letter tiles word puzzle game",
    "story-f124e28d-109a-4d1e-9f65-cc3f68190029": "White House press briefing President Donald Trump official photograph",
    "story-af219b63-1256-48db-8067-999e55cd7bae": "Iran Tehran skyline city",
    "story-7a38178c-68e9-43d2-b7f1-fe98fa5c9ffc": "cargo ship container port",
    "story-39090e52-2612-4afb-b045-26c597b93685": "computer server racks data centre",
    "story-2cfdf3b8-155e-4c7f-99ca-ebbae5f05b2d": "electricity power grid transmission lines",
    "story-44acbdc5-3077-4eb5-b1e2-77b196cc277f": "African hospital clinic medicines healthcare",
    "story-548e87e0-366c-4811-85ac-e4bb6512365e": "African seaport container terminal",

    "story-839140bc-504b-433d-930b-66a08b1e249c": "Crazy Horse Memorial Black Hills mountain carving",
    "story-9893b796-1aaf-4713-bf5f-e7eae1536142": "word association puzzle letter tiles",
    "story-0e5d6bb6-d5a5-4a4f-8d3a-5674d2f408f3": "Mamelodi Sundowns football team match South Africa",
    "story-924cbfa4-dd4a-4f38-850a-6292df75014a": "adaptive clothing fashion inclusive apparel",
}
STORY_TITLES = {
    "story-cb6a81e6-50c4-49e5-8b57-647639e171f9": "US and Israel Launch Major Strikes on Iran",
    "story-548e87e0-366c-4811-85ac-e4bb6512365e": "Regional Trade and Infrastructure Development Shape Africa's Economic Integration",
    "story-9df800ce-aa04-4178-9af1-074eac1ac989": "Exploring Spiritual Symbolism and the Birds That Represent Loved Ones and Heaven",
    "story-d4fbb8a3-2713-4eaa-87f2-aca3e9c61fa9": "Snap Agrees to Multi-Million Dollar Settlement Over Teen Safety Featuring New Predator Protections",
    "story-b3498b19-53f0-4d94-9912-6c507a025f92": "Anthropic Admits Claude Chat Titles and Location Data Were Sent to a Third Party",
    "story-d07e6615-f433-4825-8a83-4985795245eb": "U.S. Healthcare Costs Reach Crisis Levels",
    "story-23684dd8-5827-4301-879a-71931de18f72": "Global Renewable Energy and Grid Modernization Investments Surge",
    "story-89fea63c-531d-46b0-b22d-04afe6990fa3": "Cuba Displays Strike Damage",
    "story-0375e180-5e8f-4965-af7b-876dcbc40e38": "Molecular Flexibility and Cholesterol Reduction Findings",
    "story-1ed52e76-3556-451e-b56b-300d84752cbe": "Dominic Calvert-Lewin Reveals Family Death Threats",
    "story-aa5c874c-2303-4008-9da6-56b6f5777c46": "Wordle #2023 Arrives on January 2",
    "story-f124e28d-109a-4d1e-9f65-cc3f68190029": "President Trump Confirms U.S. Airstrikes on Iran",
    "story-af219b63-1256-48db-8067-999e55cd7bae": "US and Israel Launch Major New Airstrikes Across Iran",
    "story-7a38178c-68e9-43d2-b7f1-fe98fa5c9ffc": "Global Supply Chains Face Severe Pressure From Tariffs",
    "story-39090e52-2612-4afb-b045-26c597b93685": "Global AI Market Expands Rapidly",
    "story-2cfdf3b8-155e-4c7f-99ca-ebbae5f05b2d": "Global Energy Vulnerabilities Highlighted",
    "story-44acbdc5-3077-4eb5-b1e2-77b196cc277f": "African Public Health Access",
    "story-548e87e0-366c-4811-85ac-e4bb6512365e": "African Regional Trade and Infrastructure",
    "story-cb6a81e6-50c4-49e5-8b57-647639e171f9": "US and Israel Launch Major Strikes on Iran",
    "story-839140bc-504b-433d-930b-66a08b1e249c": "Crazy Horse Mountain Carving",
    "story-9893b796-1aaf-4713-bf5f-e7eae1536142": "NYT Connections #1301",
    "story-0e5d6bb6-d5a5-4a4f-8d3a-5674d2f408f3": "Mamelodi Sundowns Forward Arthur Sales",
    "story-924cbfa4-dd4a-4f38-850a-6292df75014a": "Adaptive Apparel Transforms Global Markets",
}

def openverse_search_entry(query: str, title: str) -> dict:
    params = urllib.parse.urlencode({
        "q": query, "license": "cc0,pdm,by,by-sa",
        "image_type": "photo", "orientation": "landscape", "page_size": 20,
    })
    request = urllib.request.Request(
        "https://api.openverse.org/v1/images/?" + params,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
        payload = json.loads(response.read().decode("utf-8"))
    for item in payload.get("results", []):
        creator = html.unescape(str(item.get("creator") or "")).strip()
        license_name = str(item.get("license") or "").strip().upper()
        license_version = str(item.get("license_version") or "").strip()
        license_url = str(item.get("license_url") or "").strip()
        landing = str(item.get("foreign_landing_url") or "").strip()
        source_url = str(item.get("thumbnail") or item.get("url") or "").strip()
        width, height = int(item.get("width") or 0), int(item.get("height") or 0)
        if not creator or creator.lower() in {"unknown", "anonymous", "n/a"}:
            continue
        if not license_name or not license_url.startswith("https://"):
            continue
        if not landing.startswith("https://") or not source_url.startswith("https://"):
            continue
        if width < 640 or height < 400:
            continue
        return {
            "title": title, "url": source_url, "original_url": item.get("url") or source_url,
            "creator": creator, "license": (license_name + " " + license_version).strip(),
            "license_url": license_url, "landing": landing,
            "provider": str(item.get("source") or "Openverse").title(),
            "alt": html.unescape(str(item.get("title") or title)),
            "query": query, "width": width, "height": height,
            "fetched": time.strftime("%Y-%m-%d"),
        }
    raise RuntimeError("Openverse returned no relevant, attributed image for: " + query)


def commons_search_entry(query: str, title: str) -> dict:
    params = urllib.parse.urlencode({
        "action": "query", "format": "json", "generator": "search",
        "gsrsearch": query, "gsrnamespace": 6,
        "gsrlimit": 12, "prop": "imageinfo", "iiprop": "url|size|extmetadata",
        "iiurlwidth": 1600,
    })
    time.sleep(1.2)  # Wikimedia Commons API etiquette: avoid request bursts.
    request = urllib.request.Request(
        "https://commons.wikimedia.org/w/api.php?" + params,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
        payload = json.loads(response.read().decode("utf-8"))
    pages = payload.get("query", {}).get("pages", {})
    for page in sorted(pages.values(), key=lambda p: int(p.get("index", 9999))):
        info = (page.get("imageinfo") or [{}])[0]
        meta = info.get("extmetadata") or {}
        license_name = (meta.get("LicenseShortName") or {}).get("value", "").strip()
        license_url = (meta.get("LicenseUrl") or {}).get("value", "").strip()
        creator = (meta.get("Artist") or {}).get("value", "").strip()
        description = (meta.get("ImageDescription") or {}).get("value", "").strip()
        description = re.sub(r"<[^>]+>", " ", html.unescape(description))
        if not license_name or not creator or not license_url:
            continue
        if int(info.get("width") or 0) < 640 or int(info.get("height") or 0) < 400:
            continue
        source_url = info.get("thumburl") or info.get("url") or ""
        landing = "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(page.get("title", "").replace(" ", "_"), safe=":/()_,")
        if not source_url.startswith("https://") or not landing.startswith("https://"):
            continue
        # Require at least one useful query term in the title/description. This
        # avoids assigning an unrelated Commons search result merely to fill a slot.
        haystack = (page.get("title", "") + " " + description).lower()
        terms = [t for t in query.lower().split() if len(t) > 3]
        if terms and not any(term in haystack for term in terms):
            continue
        return {
            "title": title, "url": source_url, "original_url": info.get("url") or source_url,
            "creator": creator, "license": license_name, "license_url": license_url,
            "landing": landing, "provider": "Wikimedia Commons",
            "alt": description or title, "query": query,
            "width": info.get("width"), "height": info.get("height"),
            "fetched": time.strftime("%Y-%m-%d"),
        }
    raise RuntimeError("Wikimedia Commons returned no relevant, attributed image for: " + query)

# These two earlier direct upload.wikimedia.org paths were malformed. Resolve
# their exact Commons filenames through Special:FilePath before localizing.
def commons_file_url(filename: str, width: int = 1280) -> str:
    return (
        "https://commons.wikimedia.org/wiki/Special:FilePath/"
        + urllib.parse.quote(filename, safe="")
        + f"?width={width}"
    )

URL_OVERRIDES = {
    "story-a32b251a-b123-4df9-99e3-ee5755e5823e": "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/PrepaymentMeter.jpg/960px-PrepaymentMeter.jpg",
    "story-e4ee3297-3d97-43a1-9474-08b833240109": commons_file_url(
        "Google-Deep Mind headquarters in London, 6 Pancras Square.jpg"
    ),
    "story-18fa5b29-95aa-4963-a9b0-7a06b246bd21": "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a2/Wooden_srcabble_tiles.jpg/1280px-Wooden_srcabble_tiles.jpg",
    "story-3b553212-4e12-4438-a693-3d1a35b66171": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/AutomatedManufacturingResearchFacility_029.jpg/1280px-AutomatedManufacturingResearchFacility_029.jpg",
    "story-9a95a9f8-24aa-4607-867c-56335fc04279": commons_file_url("Dcentre racks.jpg", 640),
    "story-4869bbac-9c96-43db-a0c8-f9839791f951": commons_file_url(
        "Out Reach To Africa clinic in Rwebisengo - Flickr - Dave Proffer (1).jpg", 1280
    ),
    "story-653a235d-0006-4dea-970b-ffd5d0828251": commons_file_url(
        "Oklahoma City, OK- Field Hearing on medical debt (16055950036).jpg", 1280
    ),
    "story-05cb3909-07df-4697-be21-26b2c3ca96f8": "https://upload.wikimedia.org/wikipedia/commons/4/48/Eko_O_Ni_Baje_bus.jpg",
    "story-972563ee-5465-45cc-b3ce-9e1f63f67f45": "https://upload.wikimedia.org/wikipedia/commons/9/9c/Evening_in_Havana1.jpg",
    "story-c962a78f-2597-49ae-91cd-9812f19a0ec0": "https://upload.wikimedia.org/wikipedia/commons/0/0a/43461-African_Union_37th_Summit.jpg",
    "story-bddb8220-96db-469b-b83f-49d7c654fa19": commons_file_url("Barič explosion from 30km away.jpg", 1280),
    "story-acc7bf2c-faec-4682-8bac-2fbed2e6cba2": commons_file_url(
        "Savory & Moore Ltd, London; the interior of the pharmacy; wo Wellcome V0029731.jpg", 1280
    ),
    "story-777b3cc2-2cc2-47e0-a84c-5818488b8535": commons_file_url(
        "Journalist at work... laptop, recorder.... 08.jpg", 1280
    ),
    "story-e8547baa-837b-4d92-9480-ae0bb4739f8e": commons_file_url(
        "European Central Bank building.jpg", 1280
    ),
    "story-60286557-d626-42bd-8c80-1fe7a98dbb16": commons_file_url(
        "Staff meeting.jpg", 1280
    ),
    "story-9f1bd1c3-de2d-4353-9ef3-2ef657fc44a9": commons_file_url("Pharmaceutical Factory.jpg", 1280),
}

ENTRY_OVERRIDES = {
    "story-9a95a9f8-24aa-4607-867c-56335fc04279": {
        "title": "Big Tech Faces Mounting Pressure to Prove Returns on Record AI Capital Spending",
        "creator": "Lgate74",
        "license": "CC BY 3.0",
        "license_url": "https://creativecommons.org/licenses/by/3.0/",
        "landing": "https://commons.wikimedia.org/wiki/File:Dcentre_racks.jpg",
        "provider": "Wikimedia Commons",
        "alt": "Rows of server racks in a data centre",
        "query": "Big Tech AI capital spending and data centre capacity",
        "width": 644,
        "height": 425,
        "fetched": "2026-12-29",
    },
    "story-05cb3909-07df-4697-be21-26b2c3ca96f8": {
        "title": "Commuter’s Canvas Project Documents Generations of Hand-Painted Truck Art Across Nigeria",
        "creator": "Slashme",
        "license": "CC BY-SA 3.0",
        "license_url": "https://creativecommons.org/licenses/by-sa/3.0/",
        "landing": "https://commons.wikimedia.org/wiki/File:Eko_O_Ni_Baje_bus.jpg",
        "provider": "Wikimedia Commons",
        "alt": "Lagos bus with hand-painted Eyo masquerades and the slogan Eko o ni baje; an example of Nigerian vehicle art.",
        "query": "Hand-painted Eyo masquerades on a Lagos public-transport bus, Nigerian vehicle art",
        "width": 1288,
        "height": 1544,
        "fetched": "2026-12-29",
    },
    "story-972563ee-5465-45cc-b3ce-9e1f63f67f45": {
        "title": "United States Launches Airstrikes on Havana as Lawmakers and Military Figures Question Strategic Plan",
        "creator": "Michael Kuhn (kuhnmi)",
        "license": "CC BY 2.0",
        "license_url": "https://creativecommons.org/licenses/by/2.0/",
        "landing": "https://commons.wikimedia.org/wiki/File:Evening_in_Havana1.jpg",
        "provider": "Wikimedia Commons",
        "alt": "Havana skyline at dusk, Cuba (file photograph; not a photograph of the reported strikes).",
        "query": "Havana skyline at dusk, contextual file photograph of the city",
        "width": 5941,
        "height": 3342,
        "fetched": "2026-12-29",
    },
    "story-c962a78f-2597-49ae-91cd-9812f19a0ec0": {
        "title": "African Leaders Join Global Condemnation of United States Airstrikes on Cuba",
        "creator": "Johnson Matandi",
        "license": "CC0 1.0",
        "license_url": "https://creativecommons.org/publicdomain/zero/1.0/",
        "landing": "https://commons.wikimedia.org/wiki/File:43461-African_Union_37th_Summit.jpg",
        "provider": "Wikimedia Commons",
        "alt": "Heads of state and government at the 37th Ordinary Session of the African Union Assembly (file photo).",
        "query": "Heads of state and government at the African Union Assembly",
        "width": 1520,
        "height": 811,
        "fetched": "2026-12-29",
    },
    "story-bddb8220-96db-469b-b83f-49d7c654fa19": {
        "title": "Holiday Ceasefires, Mass Protests and a Deadly Factory Blast Shake the Weekend",
        "creator": "u/Much-Effective2911",
        "license": "CC BY 4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "landing": "https://commons.wikimedia.org/wiki/File:Barič_explosion_from_30km_away.jpg",
        "source": "https://www.reddit.com/r/interestingasfuck/s/x29PSAyRiU",
        "provider": "Wikimedia Commons",
        "alt": "Distant view of the Barič explosives-factory explosion plume in Serbia, photographed from about 30 kilometres away; a file photograph for the factory-blast report.",
        "query": "Distant view of the Barič explosion plume from 30 kilometres away",
        "width": 3024,
        "height": 4032,
        "fetched": "2026-12-29",
    },
    "story-acc7bf2c-faec-4682-8bac-2fbed2e6cba2": {
        "title": "Global Specialty Pharmacy Market to Reach $1.01 Trillion as High Costs and Biosimilars Shape Care",
        "creator": "Wellcome Library, London",
        "license": "CC BY 4.0",
        "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "landing": "https://commons.wikimedia.org/wiki/File:Savory_%26_Moore_Ltd,_London;_the_interior_of_the_pharmacy;_wo_Wellcome_V0029731.jpg",
        "provider": "Wikimedia Commons",
        "alt": "Historic pharmacy interior with wooden shelves of labelled medicine bottles and jars.",
        "query": "Pharmacy interior and medicines, contextual file photograph",
        "width": 3100,
        "height": 2340,
        "fetched": "2026-12-30",
    },
    "story-777b3cc2-2cc2-47e0-a84c-5818488b8535": {
        "title": "Generative AI Search Tools Pose Significant Threat to Long-Term Traffic and News Monetization",
        "creator": "Frederick Noronha",
        "license": "CC BY-SA 4.0",
        "license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
        "landing": "https://commons.wikimedia.org/wiki/File:Journalist_at_work..._laptop,_recorder...._08.jpg",
        "provider": "Wikimedia Commons",
        "alt": "Journalist working at a laptop with a recorder; illustrative newsroom file photograph.",
        "query": "Journalist at work on laptop with recorder, newsroom file photograph",
        "width": 4320,
        "height": 2432,
        "fetched": "2026-12-30",
    },
    "story-e8547baa-837b-4d92-9480-ae0bb4739f8e": {
        "title": "Major Global Central Banks Signal Divergent Monetary Policy Paths and Further Rate Increases for 2027",
        "creator": "Tobiasi0",
        "license": "CC BY-SA 4.0",
        "license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
        "landing": "https://commons.wikimedia.org/wiki/File:European_Central_Bank_building.jpg",
        "provider": "Wikimedia Commons",
        "alt": "European Central Bank building in Frankfurt; illustrative central-bank file photograph.",
        "query": "European Central Bank building, central banking file photograph",
        "width": 3280,
        "height": 2620,
        "fetched": "2026-12-30",
    },
    "story-60286557-d626-42bd-8c80-1fe7a98dbb16": {
        "title": "Enterprise Leaders Conceal AI Return on Investment Figures Amid Widespread Measurement Struggles",
        "creator": "Robert Scoble",
        "license": "CC BY 2.0",
        "license_url": "https://creativecommons.org/licenses/by/2.0/",
        "landing": "https://commons.wikimedia.org/wiki/File:Staff_meeting.jpg",
        "provider": "Wikimedia Commons",
        "alt": "People working in a conference room with laptops; illustrative enterprise-workplace file photograph.",
        "query": "Business staff meeting with laptops, enterprise technology file photograph",
        "width": 3168,
        "height": 2112,
        "fetched": "2026-12-30",
    },
    "story-9f1bd1c3-de2d-4353-9ef3-2ef657fc44a9": {
        "title": "Kenya and Nigeria Reach Regulatory Milestones as Africa Pursues Local Pharmaceutical Manufacturing",
        "creator": "Habin Zhang",
        "license": "CC BY-SA 4.0",
        "license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
        "landing": "https://commons.wikimedia.org/wiki/File:Pharmaceutical_Factory.jpg",
        "provider": "Wikimedia Commons",
        "alt": "Pharmaceutical manufacturing facility interior with stainless-steel processing equipment behind cleanroom windows.",
        "query": "Pharmaceutical manufacturing facility interior and stainless-steel production equipment",
        "width": 3472,
        "height": 3472,
        "fetched": "2026-12-30",
    },
}


def download_image(url: str) -> tuple[bytes, int, int]:
    delays = (8, 20, 40)
    last_error = None
    for attempt in range(len(delays) + 1):
        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
                "Referer": "https://commons.wikimedia.org/",
            },
        )
        try:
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
        except HTTPError as exc:
            last_error = exc
            if exc.code not in (429, 500, 502, 503, 504) or attempt >= len(delays):
                raise
            retry_after = (exc.headers.get("Retry-After") or "").strip()
            try:
                delay = min(60, max(5, int(retry_after)))
            except ValueError:
                delay = delays[attempt]
            print(f"HTTP {exc.code} for image source; retrying in {delay}s (attempt {attempt + 2}).")
            time.sleep(delay)
        except Exception as exc:
            last_error = exc
            raise
    raise RuntimeError(f"image download retries exhausted: {last_error}")

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--only", default="", help="comma-separated exact story keys to localize")
    args = parser.parse_args()
    selected = {item.strip() for item in args.only.split(",") if item.strip()}
    if not MANIFEST_PATH.exists():
        raise SystemExit("covers.json is missing")
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    for key in sorted(selected):
        entry = manifest.get(key) or {}
        if key in ENTRY_OVERRIDES:
            entry.update(ENTRY_OVERRIDES[key])
        if not entry.get("url") and key in STORY_COMMONS_QUERIES:
            query = STORY_COMMONS_QUERIES[key]
            print(f"COMMONS SEARCH {key}: {query}")
            try:
                entry = commons_search_entry(query, STORY_TITLES[key])
            except Exception as commons_exc:
                print(f"COMMONS SEARCH FAILED {key}: {commons_exc}")
                try:
                    # Wikimedia Commons asks automated clients to avoid bursts.
                    # Back off before the independent Openverse search.
                    time.sleep(2)
                    print(f"OPENVERSE SEARCH {key}: {query}")
                    entry = openverse_search_entry(query, STORY_TITLES[key])
                except Exception as openverse_exc:
                    print(f"OPENVERSE SEARCH FAILED {key}: {openverse_exc}")
                    continue
        if entry:
            manifest[key] = entry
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
        if selected and key not in selected:
            continue
        if key in ENTRY_OVERRIDES:
            entry.update(ENTRY_OVERRIDES[key])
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
            time.sleep(0.35)
        except Exception as exc:  # keep the rest of the repair pass moving
            failed.append({"key": key, "url": source_url, "reason": str(exc)})
            print(f"SKIPPED {key}: {exc}")

    if localized or any(key in URL_OVERRIDES for key in manifest):
        MANIFEST_PATH.write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    if selected:
        completed = {item["key"] for item in localized}
        completed.update(item["key"] for item in skipped if item.get("reason") == "already local")
        missing = selected - completed - {item["key"] for item in failed}
        failed.extend({"key": key, "reason": "requested story key is absent from covers.json" if key not in manifest else "requested story was not localized"} for key in sorted(missing))

    summary = {
        "selected": sorted(selected),
        "localized": len(localized),
        "already_local_or_skipped": len(skipped),
        "failed": len(failed),
        "files": localized,
        "skipped": skipped,
        "failures": failed,
    }
    print("COVER LOCALIZATION SUMMARY " + json.dumps(summary, ensure_ascii=False))
    return 1 if selected and failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
