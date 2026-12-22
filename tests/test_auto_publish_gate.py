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

if __name__ == "__main__":
    unittest.main()
