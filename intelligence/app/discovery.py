"""Multilingual source discovery through fixed Google News RSS endpoints."""
from __future__ import annotations

import html
import re
from defusedxml import ElementTree as ET
from dataclasses import dataclass
from email.utils import parsedate_to_datetime
from urllib.parse import urlencode

import httpx

LANGUAGES = {
    "en": ("en-US", "US", "US:en"),
    "sw": ("sw", "KE", "KE:sw"),
    "fr": ("fr", "FR", "FR:fr"),
    "ar": ("ar", "EG", "EG:ar"),
    "es": ("es-419", "ES", "ES:es"),
    "pt": ("pt-PT", "PT", "PT:pt"),
    "de": ("de", "DE", "DE:de"),
    "zh": ("zh-CN", "CN", "CN:zh-Hans"),
    "hi": ("hi", "IN", "IN:hi"),
}


@dataclass(frozen=True)
class DiscoveredSource:
    title: str
    publisher: str
    url: str
    published_at: str | None
    snippet: str
    language: str


def build_feed_url(query: str, language: str) -> str:
    if language not in LANGUAGES:
        raise ValueError(f"Unsupported language code: {language}")
    hl, gl, ceid = LANGUAGES[language]
    params = urlencode({"q": query, "hl": hl, "gl": gl, "ceid": ceid})
    return f"https://news.google.com/rss/search?{params}"


def _clean(value: str | None, limit: int) -> str:
    if not value:
        return ""
    value = re.sub(r"<[^>]*>", " ", html.unescape(value))
    return re.sub(r"\s+", " ", value).strip()[:limit]


def parse_google_news_rss(xml_text: str, language: str, limit: int = 10) -> list[DiscoveredSource]:
    if language not in LANGUAGES:
        raise ValueError(f"Unsupported language code: {language}")
    if len(xml_text) > 1_000_000:
        raise ValueError("RSS response exceeds the 1 MB safety limit.")
    root = ET.fromstring(xml_text)
    items: list[DiscoveredSource] = []
    for item in root.findall("./channel/item")[:max(1, min(limit, 20))]:
        title = _clean(item.findtext("title"), 300)
        url = (item.findtext("link") or "").strip()
        if not title or not url.startswith("https://"):
            continue
        source = item.find("source")
        publisher = _clean(source.text if source is not None else "", 160) or "Unknown publisher"
        published = item.findtext("pubDate")
        try:
            published = parsedate_to_datetime(published).isoformat() if published else None
        except (TypeError, ValueError, OverflowError):
            published = None
        items.append(DiscoveredSource(
            title=title,
            publisher=publisher,
            url=url[:2048],
            published_at=published,
            snippet=_clean(item.findtext("description"), 1200),
            language=language,
        ))
    return items


async def discover_sources(query: str, language: str, limit: int = 10) -> list[DiscoveredSource]:
    """Fetch only the fixed Google News RSS host; never accept caller-supplied URLs."""
    url = build_feed_url(query, language)
    timeout = httpx.Timeout(10.0, connect=4.0)
    headers = {"User-Agent": "IronTealResearch/0.1 (+editorial research)"}
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
        response = await client.get(url, headers=headers)
        response.raise_for_status()
        if len(response.content) > 1_000_000:
            raise ValueError("RSS response exceeds the 1 MB safety limit.")
        return parse_google_news_rss(response.text, language, limit)
