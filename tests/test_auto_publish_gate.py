import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "research-kit"
sys.path.insert(0, str(ROOT))
import auto_publish_gate


class PublicationGateTests(unittest.TestCase):
    def test_missing_factcheck_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            article = Path(tmp) / "draft.md"
            article.write_text("# A sufficiently descriptive headline\n\n" + ("A reported sentence [1]. " * 300), encoding="utf-8")
            result = auto_publish_gate.evaluate(article)
            self.assertFalse(result["passed"])
            self.assertTrue(any("fact-check report" in reason for reason in result["reasons"]))

    def test_placeholder_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            article = Path(tmp) / "draft.md"
            article.write_text("# Untitled draft\n\nTODO " + ("Reported sentence [1]. " * 300), encoding="utf-8")
            result = auto_publish_gate.evaluate(article)
            self.assertFalse(result["passed"])
            self.assertTrue(any("placeholder" in reason for reason in result["reasons"]))

    def test_rejects_citations_and_claims_not_in_source_list(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "research-kit"
            articles = root / "articles"
            checks = root / "factcheck"
            articles.mkdir(parents=True)
            checks.mkdir()
            article = articles / "draft.md"
            body = "# A sufficiently descriptive newsroom headline\\n\\n*By Test Writer · December 2026*\\n\\n" + ("A reported sentence [9] supports this account. " * 125)
            sources = "\\n\\n### Sources\\n\\n1. [Source One](https://one.example.org/a)\\n2. [Source Two](https://two.example.org/b)\\n3. [Source Three](https://three.example.org/c)\\n"
            article.write_text(body + sources, encoding="utf-8")
            (checks / "draft.json").write_text(json.dumps({
                "claims": [{"claim": "test", "status": "supported", "source": 99}],
                "raw_checker_output": "checker report"
            }), encoding="utf-8")
            result = auto_publish_gate.evaluate(article)
            self.assertFalse(result["passed"])
            self.assertTrue(any("missing from the source list" in reason for reason in result["reasons"]))
            self.assertTrue(any("source-level verification" in reason for reason in result["reasons"]))

    def test_verified_well_sourced_article_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "research-kit"
            articles = root / "articles"
            checks = root / "factcheck"
            articles.mkdir(parents=True)
            checks.mkdir()
            article = articles / "draft.md"
            body = "# A sufficiently descriptive newsroom headline\n\n*By Test Writer · December 2026*\n\n" + ("A reported sentence [1] supports the factual account. " * 125)
            sources = "\n\n### Sources\n\n1. [Source One](https://one.example.org/a)\n2. [Source Two](https://two.example.org/b)\n3. [Source Three](https://three.example.org/c)\n"
            article.write_text(body + sources, encoding="utf-8")
            (checks / "draft.json").write_text(json.dumps({
                "claims": [{"claim": "test", "status": "supported", "source": 1}],
                "raw_checker_output": "{\"claims\":[{\"status\":\"supported\"}]}"
            }), encoding="utf-8")
            result = auto_publish_gate.evaluate(article)
            self.assertTrue(result["passed"], result["reasons"])
            self.assertEqual(result["source_count"], 3)


if __name__ == "__main__":
    unittest.main()
