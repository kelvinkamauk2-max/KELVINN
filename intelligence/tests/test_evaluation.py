from __future__ import annotations

import unittest

from intelligence.evaluation.scoring import aggregate_discovery_scores, score_discovery_case


class DiscoveryEvaluationTests(unittest.TestCase):
    def test_precision_recall_and_rank_are_calculated(self):
        score = score_discovery_case(
            ["BBC", "Reuters", "Nation"],
            ["Nation", "Unknown", "Reuters"],
        )
        self.assertEqual(score["hit_count"], 2)
        self.assertEqual(score["precision"], 0.6667)
        self.assertEqual(score["recall"], 0.6667)
        self.assertEqual(score["reciprocal_rank"], 1.0)

    def test_publisher_names_are_normalised_and_duplicates_removed(self):
        score = score_discovery_case(
            ["The Daily Nation"],
            ["the daily nation", "The-Daily Nation", "Other"],
        )
        self.assertEqual(score["returned_count"], 2)
        self.assertEqual(score["precision"], 0.5)
        self.assertEqual(score["recall"], 1.0)

    def test_non_latin_publisher_names_are_preserved(self):
        score = score_discovery_case(["الجزيرة"], ["الجزيرة", "BBC"])
        self.assertEqual(score["hit_count"], 1)
        self.assertEqual(score["precision"], 0.5)
        self.assertEqual(score["recall"], 1.0)

    def test_empty_results_are_scored_as_zero(self):
        score = score_discovery_case(["Reuters"], [])
        self.assertEqual(score["precision"], 0.0)
        self.assertEqual(score["recall"], 0.0)

    def test_aggregate_reports_case_count_and_means(self):
        report = aggregate_discovery_scores([
            {"precision": 1.0, "recall": 0.5, "reciprocal_rank": 1.0},
            {"precision": 0.5, "recall": 1.0, "reciprocal_rank": 0.5},
        ])
        self.assertEqual(report["case_count"], 2)
        self.assertEqual(report["mean_precision"], 0.75)
        self.assertEqual(report["mean_recall"], 0.75)
        self.assertEqual(report["mean_reciprocal_rank"], 0.75)


if __name__ == "__main__":
    unittest.main()
