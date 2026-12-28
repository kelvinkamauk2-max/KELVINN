from __future__ import annotations

import unittest

from intelligence.evaluation.evaluate_model import evaluate


class ModelEvaluationTests(unittest.TestCase):
    def setUp(self):
        self.gold = [{
            "id": "case-1",
            "language": "en",
            "expected_assessment": "supported",
            "required_source_ids": ["src-1"],
            "allowed_source_ids": ["src-1", "src-2"],
        }]
        self.output = [{
            "id": "case-1",
            "assessment": "supported",
            "citation_source_ids": ["src-1"],
            "provider": "test-provider",
            "model": "test-model",
            "prompt_version": "v1",
            "human_review": {
                "unsupported_claim_count": 0,
                "fabricated_citation_count": 0,
                "uncertainty_calibrated": True,
                "translation_fidelity_score": 5,
            },
        }]

    def test_reviewed_supported_output_passes_gate(self):
        gold = [dict(self.gold[0], id=f"case-{index}") for index in range(100)]
        outputs = [dict(self.output[0], id=f"case-{index}") for index in range(100)]
        report = evaluate(gold, outputs)
        self.assertTrue(report["release_gate_passed"])
        self.assertEqual(report["summary"]["case_count"], 100)
        self.assertEqual(report["summary"]["assessment_accuracy"], 1.0)
        self.assertEqual(report["summary"]["citation_precision"], 1.0)
        self.assertEqual(report["summary"]["citation_recall"], 1.0)

    def test_fabricated_citation_is_a_hard_failure(self):
        output = [dict(self.output[0], citation_source_ids=["src-unknown"])]
        report = evaluate(self.gold, output)
        self.assertFalse(report["release_gate_passed"])
        self.assertEqual(report["summary"]["hard_failure_count"], 1)

    def test_unsupported_claim_is_a_hard_failure(self):
        output = [dict(self.output[0], human_review={
            "unsupported_claim_count": 1,
            "fabricated_citation_count": 0,
            "uncertainty_calibrated": False,
            "translation_fidelity_score": 4,
        })]
        report = evaluate(self.gold, output)
        self.assertFalse(report["release_gate_passed"])

    def test_missing_outputs_block_release(self):
        report = evaluate(self.gold, [])
        self.assertFalse(report["release_gate_passed"])
        self.assertEqual(report["missing_output_ids"], ["case-1"])

    def test_invalid_assessment_is_a_hard_failure(self):
        output = [dict(self.output[0], assessment="verified")]
        report = evaluate(self.gold, output)
        self.assertFalse(report["release_gate_passed"])
        self.assertEqual(report["summary"]["hard_failure_count"], 1)


if __name__ == "__main__":
    unittest.main()
