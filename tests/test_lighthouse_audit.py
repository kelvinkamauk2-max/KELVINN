import unittest

from scripts.summarize_lighthouse_audit import build_summary, metric_text, score_text


class LighthouseAuditSummaryTests(unittest.TestCase):
    def test_score_is_reported_as_percentage(self):
        self.assertEqual(score_text({"score": 0.91}), "91 / 100")

    def test_missing_score_is_not_invented(self):
        self.assertEqual(score_text({"score": None}), "—")

    def test_millisecond_metrics_are_converted_to_seconds(self):
        self.assertEqual(metric_text({"numericValue": 2450, "numericUnit": "millisecond"}), "2.45 s")

    def test_summary_labels_lab_data_and_preserves_page_names(self):
        report = {
            "categories": {
                "performance": {"score": 0.8},
                "accessibility": {"score": 0.9},
                "best-practices": {"score": 1.0},
                "seo": {"score": 0.7},
            },
            "audits": {
                "first-contentful-paint": {"numericValue": 1200, "numericUnit": "millisecond"},
                "largest-contentful-paint": {"numericValue": 2200, "numericUnit": "millisecond"},
                "cumulative-layout-shift": {"numericValue": 0.02, "numericUnit": "unitless"},
                "total-blocking-time": {"numericValue": 100, "numericUnit": "millisecond"},
                "speed-index": {"numericValue": 1600, "numericUnit": "millisecond"},
            },
        }
        summary = build_summary([("homepage", report)])
        self.assertIn("Read-only Lighthouse lab measurements", summary)
        self.assertIn("| homepage | 80 / 100 | 90 / 100 | 100 / 100 | 70 / 100 |", summary)
        self.assertIn("1.20 s", summary)
        self.assertIn("homepage", summary)


if __name__ == "__main__":
    unittest.main()
