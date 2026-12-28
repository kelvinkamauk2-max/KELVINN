from __future__ import annotations

import unittest

from pydantic import ValidationError

from intelligence.app.comparison import compare_evidence
from intelligence.app.discovery import build_feed_url, parse_google_news_rss
from intelligence.app.models import EvidenceRecord
from intelligence.app.schemas import DiscoveryRequest


SAMPLE_RSS = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<item>
<title>Kenya announces new public health programme</title>
<link>https://example.org/health</link>
<description><![CDATA[Officials announced a <b>new programme</b> for counties.]]></description>
<pubDate>Mon, 28 Dec 2026 08:00:00 GMT</pubDate>
<source url="https://example.org">Example News</source>
</item>
<item><title>Unsafe item</title><link>javascript:alert(1)</link></item>
</channel></rss>"""


class ResearchDiscoveryTests(unittest.TestCase):
    def test_google_news_url_uses_fixed_host_and_encoded_query(self):
        url = build_feed_url("county health", "sw")
        self.assertTrue(url.startswith("https://news.google.com/rss/search?"))
        self.assertIn("q=county+health", url)
        self.assertIn("hl=sw", url)

    def test_unknown_language_is_rejected(self):
        with self.assertRaises(ValueError):
            build_feed_url("health", "xx")

    def test_rss_parser_extracts_attributed_sources(self):
        results = parse_google_news_rss(SAMPLE_RSS, "en")
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0].publisher, "Example News")
        self.assertEqual(results[0].language, "en")
        self.assertIn("new programme", results[0].snippet)

    def test_rss_response_size_is_limited(self):
        with self.assertRaises(ValueError):
            parse_google_news_rss(" " * 1_000_001, "en")

    def test_discovery_request_limits_language_count_and_rejects_duplicates(self):
        with self.assertRaises(ValidationError):
            DiscoveryRequest(query="health coverage", languages=["en", "en"])

    def test_discovery_request_rejects_unknown_language(self):
        with self.assertRaises(ValidationError):
            DiscoveryRequest(query="health coverage", languages=["xx"])

    def test_evidence_comparison_surfaces_overlap_without_verdicts(self):
        first = EvidenceRecord(
            title="County launches public health programme",
            publisher="Official Ministry",
            url="https://example.org/one",
            excerpt="The county launched a new public health programme.",
        )
        second = EvidenceRecord(
            title="Public health programme reaches county hospitals",
            publisher="Independent News",
            url="https://example.net/two",
            excerpt="The public health programme now serves county hospitals.",
        )
        result = compare_evidence([first, second])
        self.assertEqual(len(result), 1)
        self.assertIn("health", result[0].shared_terms)
        self.assertEqual(result[0].editorial_attention, "required")
        self.assertFalse(hasattr(result[0], "verdict"))


if __name__ == "__main__":
    unittest.main()
