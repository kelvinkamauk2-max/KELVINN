#!/usr/bin/env python3
"""Targeted, story-specific cover repair for the 2 January 2027 missing-cover audit.

The existing fetch-covers pipeline performs the sourcing, image validation,
localization, attribution and narrowly scoped Supabase patch. This wrapper adds
precise queries and contextual alt-text notes for the newly identified stories.
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

SCRIPT = Path(__file__).with_name("fetch-covers.py")
SPEC = importlib.util.spec_from_file_location("iron_teal_fetch_covers", SCRIPT)
covers = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(covers)

STORY_HINTS = [
    ("u s healthcare costs reach crisis levels", [
        "United States hospital healthcare costs", "medical billing hospital care",
        "healthcare insurance medical costs",
    ]),
    ("global renewable energy and grid modernization investments", [
        "solar farm wind turbines electricity grid", "renewable energy power grid infrastructure",
        "wind turbines solar panels energy storage",
    ]),
    ("cuba displays strike damage", [
        "Havana Cuba government buildings skyline file photograph",
        "Cuba Havana city skyline government buildings",
        "Havana skyline Cuba city waterfront",
        "Cuba Havana capitol building city view",
    ]),
    ("spiritual symbolism and the birds that represent loved ones", [
        "birds perched tree branches nature", "bird flying blue sky nature",
        "dove bird perched branch",
    ]),
    ("wordle 2023 arrives on january 2", [
        "five letter word puzzle letter tiles", "word game letter grid puzzle",
        "wooden letter tiles word game",
    ]),
    ("dominic calvert lewin reveals family death threats", [
        "Dominic Calvert Lewin Everton football portrait",
        "Dominic Calvert Lewin football match Everton",
        "Everton football players stadium action",
        "English Premier League football match Everton player action",
        "footballer in blue kit football stadium match action",
    ]),
    ("molecular flexibility and cholesterol reduction findings", [
        "cholesterol molecular medical research laboratory",
        "scientist microscope medical laboratory research",
        "molecular biology laboratory research",
    ]),
    ("snap agrees to multi million dollar settlement over teen safety", [
        "Snapchat social media smartphone app", "social media privacy smartphone",
        "mobile phone social media application",
    ]),
    ("president trump confirms u s airstrikes on iran", [
        "White House press briefing United States government",
        "United States government diplomatic flags building",
        "Donald Trump White House press conference",
    ]),
    ("us and israel launch major new airstrikes across iran", [
        "United States Israel Iran diplomatic flags government",
        "United Nations diplomacy Iran United States meeting",
        "Iran government building flag diplomatic file photograph",
        "Iranian flag government building Tehran",
        "Middle East diplomatic meeting national flags file photograph",
    ]),
    ("global supply chains face severe pressure from tariffs", [
        "container port cargo ship global trade logistics",
        "shipping containers freight port supply chain",
        "cargo freight train container logistics",
    ]),
    ("global ai market expands rapidly as enterprises shift", [
        "data center server racks computing infrastructure",
        "computer servers data centre technology",
        "artificial intelligence computer infrastructure server racks",
        "data center server room network equipment",
        "computer data centre server aisle technology infrastructure",
    ]),
    ("global energy vulnerabilities highlighted as geopolitical conflicts", [
        "electricity transmission power grid infrastructure",
        "power station energy infrastructure electricity",
        "oil refinery energy production infrastructure",
    ]),
    ("persistent regulatory hurdles and supply shortages challenge african public health", [
        "African healthcare clinic medical workers",
        "African hospital medicine healthcare supplies",
        "public health medical clinic Africa",
        "hospital pharmacy medicines shelves Africa",
        "African doctor nurse hospital patient care",
    ]),
    ("regional trade and infrastructure development shape africa", [
        "African cargo port shipping containers",
        "East African freight train logistics",
        "African border trade trucks infrastructure",
        "African port shipping container terminal cargo",
        "African highway freight trucks transport trade",
    ]),
    ("us and israel launch major strikes on iran", [
        "United Nations diplomacy Iran United States meeting",
        "United States Iran diplomatic flags government building",
        "Iran government building flag diplomatic file photograph",
    ]),
    ("crazy horse mountain carving continues", [
        "Crazy Horse Memorial mountain carving South Dakota",
        "Crazy Horse Memorial Black Hills monument",
    ]),
    ("nyt connections 1301 provides challenging word groups", [
        "word association puzzle letter tiles grid",
        "five letter word puzzle game tiles",
        "word game puzzle grid letters",
    ]),
    ("mamelodi sundowns brazilian forward arthur sales", [
        "Mamelodi Sundowns football team match",
        "Arthur Sales Mamelodi Sundowns football",
        "South African football stadium match action",
    ]),
    ("adaptive apparel transforms global markets", [
        "adaptive clothing inclusive fashion garments",
        "adaptive apparel accessible clothing design",
        "fashion clothing garment design studio",
    ]),
    ("anthropic admits claude chat titles and location data", [
        "artificial intelligence chat interface laptop",
        "digital privacy data security computer",
        "cybersecurity laptop computer data protection",
    ]),
]

covers.STORY_QUERY_HINTS = tuple(covers.STORY_QUERY_HINTS) + tuple(STORY_HINTS)

CONTEXTUAL_NOTES = {
    "story-89fea63c-531d-46b0-b22d-04afe6990fa3":
        "File photograph; not a photograph of the reported damage or military action.",
    "story-f124e28d-109a-4d1e-9f65-cc3f68190029":
        "File photograph; not a photograph of the reported military action.",
    "story-af219b63-1256-48db-8067-999e55cd7bae":
        "File photograph; not a photograph of the reported military action.",
    "story-cb6a81e6-50c4-49e5-8b57-647639e171f9":
        "File photograph; not a photograph of the reported military action.",
    "story-1ed52e76-3556-451e-b56b-300d84752cbe":
        "File photograph; not a depiction of the reported threats.",
    "story-0e5d6bb6-d5a5-4a4f-8d3a-5674d2f408f3":
        "File photograph; not a depiction of the reported collision.",
    "story-d4fbb8a3-2713-4eaa-87f2-aca3e9c61fa9":
        "Illustrative file photograph; not an image of a specific incident.",
}

def annotate(candidate, key):
    note = CONTEXTUAL_NOTES.get(key)
    if note:
        alt = str(candidate.get("alt") or "Illustrative file photograph").strip()
        if note.lower() not in alt.lower():
            candidate["alt"] = f"{alt} {note}"
    return candidate

_original_save_cover = covers.save_cover
def save_cover_with_context(candidate, key):
    annotate(candidate, key)
    return _original_save_cover(candidate, key)

_original_track_unsplash = covers.track_unsplash_download
def track_unsplash_with_context(candidate):
    # Unsplash candidates are hotlinked and do not pass through save_cover().
    # The story key is unavailable here, so their original descriptive alt is
    # retained; all contextual keys prefer the local Commons/Openverse sources.
    return _original_track_unsplash(candidate)

covers.save_cover = save_cover_with_context
covers.track_unsplash_download = track_unsplash_with_context

if __name__ == "__main__":
    covers.main()
