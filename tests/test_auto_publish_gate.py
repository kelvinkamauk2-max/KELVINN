import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "research-kit"
sys.path.insert(0, str(ROOT))
import auto_publish_gate
import article_quality_engine


def article_text(title="A sufficiently descriptive newsroom headline"):
    paragraphs = []
    for p in range(8):
        sentences = []
        for s in range(4):
            sentences.append(
                "Officials in region %d reported in update %d that the programme "
                "reached its latest milestone after reviewing public records and "
                "independent evidence [1]." % (p, s)
            )
        paragraphs.append(" ".join(sentences))
    return (
        "# " + title + "\n\n"
        "**Dek:** A concise summary of the reported development and its significance.\n\n"
        "*By Test Writer · December 2026*\n\n"
        "## Background and context\n\n" + "\n\n".join(paragraphs[:4]) +
        "\n\n## What happens next\n\n" + "\n\n".join(paragraphs[4:])
    )


def source_text():
    return (
        "\n\n### Sources\n\n"
        "1. [Source One](https://one.example.org/a) — Verified source text.\n"
        "2. [Source Two](https://two.example.org/b) — Verified source text.\n"
        "3. [Source Three](https://three.example.org/c) — Verified source text.\n"
    )


def factcheck(claim_source=1):
    return {
        "claims": [{"claim": "test", "status": "supported", "source": claim_source}],
        "raw_checker_output": json.dumps({
            "claims": [{"claim": "test", "status": "supported", "source": claim_source}],
            "corrected_article": "reviewed article"
        })
    }


class PublicationGateTests(unittest.TestCase):
    def test_missing_factcheck_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "research-kit"
            articles, checks = root / "articles", root / "factcheck"
            articles.mkdir(parents=True)
            checks.mkdir()
            article = articles / "draft.md"
            article.write_text(article_text() + source_text(), encoding="utf-8")
            result = auto_publish_gate.evaluate(article)
            self.assertFalse(result["passed"])
            self.assertTrue(any("fact-check report" in reason for reason in result["reasons"]))

    def test_placeholder_headline_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "research-kit"
            articles, checks = root / "articles", root / "factcheck"
            articles.mkdir(parents=True)
            checks.mkdir()
            article = articles / "draft.md"
            article.write_text(article_text("Headline: breaking news") + source_text(), encoding="utf-8")
            (checks / "draft.json").write_text(json.dumps(factcheck()), encoding="utf-8")
            result = auto_publish_gate.evaluate(article)
            self.assertFalse(result["passed"])
            self.assertTrue(any("headline" in reason.lower() for reason in result["reasons"]))

    def test_rejects_citations_and_claims_not_in_readable_source_list(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "research-kit"
            articles, checks = root / "articles", root / "factcheck"
            articles.mkdir(parents=True)
            checks.mkdir()
            article = articles / "draft.md"
            article.write_text(article_text().replace("[1]", "[9]") + source_text(), encoding="utf-8")
            (checks / "draft.json").write_text(json.dumps(factcheck(99)), encoding="utf-8")
            result = auto_publish_gate.evaluate(article)
            self.assertFalse(result["passed"])
            self.assertTrue(any("source numbers missing" in reason for reason in result["reasons"]))
            self.assertTrue(any("readable source-level verification" in reason for reason in result["reasons"]))

    def test_fetch_errors_do_not_count_as_independent_readable_sources(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "research-kit"
            articles, checks = root / "articles", root / "factcheck"
            articles.mkdir(parents=True)
            checks.mkdir()
            article = articles / "draft.md"
            sources = source_text().replace("Verified source text.", "_fetch issue: HTTP Error 403: Forbidden_", 2)
            article.write_text(article_text() + sources, encoding="utf-8")
            (checks / "draft.json").write_text(json.dumps(factcheck()), encoding="utf-8")
            result = auto_publish_gate.evaluate(article)
            self.assertFalse(result["passed"])
            self.assertTrue(any("three independently readable" in reason for reason in result["reasons"]))

    def test_repeated_prose_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            repeated = "The same sentence is repeated to simulate an incomplete generated article [1]."
            content = (
                "# A sufficiently descriptive newsroom headline\n\n"
                "**Dek:** A concise summary of the reported development.\n\n"
                "*By Test Writer · December 2026*\n\n"
                "## Background\n\n" + "\n\n".join([repeated * 5] * 4) +
                "\n\n## Next steps\n\n" + "\n\n".join([repeated * 5] * 4)
            )
            result = article_quality_engine.evaluate_article(content)
            self.assertFalse(result["passed"])
            self.assertTrue(any("repeated" in reason for reason in result["reasons"]))

    def test_verified_well_structured_article_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "research-kit"
            articles, checks = root / "articles", root / "factcheck"
            articles.mkdir(parents=True)
            checks.mkdir()
            article = articles / "draft.md"
            article.write_text(article_text() + source_text(), encoding="utf-8")
            (checks / "draft.json").write_text(json.dumps(factcheck()), encoding="utf-8")
            result = auto_publish_gate.evaluate(article)
            self.assertTrue(result["passed"], result["reasons"])
            self.assertEqual(result["source_count"], 3)
            self.assertEqual(result["paragraph_count"], 8)
            self.assertEqual(result["subheading_count"], 2)


if __name__ == "__main__":
    unittest.main()
