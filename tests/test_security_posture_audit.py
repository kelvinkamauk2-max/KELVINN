import unittest

from scripts.security_posture_audit import build_report, inspect_headers, inspect_url


class SecurityPostureAuditTests(unittest.TestCase):
    def test_header_names_are_case_insensitive(self):
        result = inspect_headers({
            "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
            "Content-Security-Policy": "default-src 'self'; frame-ancestors 'self'",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "strict-origin-when-cross-origin",
            "Permissions-Policy": "camera=(), microphone=()",
        })
        self.assertEqual(result["missing_count"], 0)
        self.assertTrue(result["hsts_has_positive_max_age"])

    def test_missing_headers_are_reported_without_claiming_exploitability(self):
        result = inspect_headers({})
        self.assertEqual(result["missing_count"], 6)
        self.assertFalse(result["hsts_has_positive_max_age"])

    def test_x_frame_options_also_counts_as_frame_protection(self):
        result = inspect_headers({"X-Frame-Options": "SAMEORIGIN"})
        frame = [x for x in result["findings"] if x["header"] == "frame-protection"][0]
        self.assertEqual(frame["status"], "present")

    def test_http_targets_are_rejected_before_network_access(self):
        result = inspect_url("unsafe", "http://example.com")
        self.assertEqual(result["status"], "fail")
        self.assertIn("HTTPS", result["error"])

    def test_report_discloses_read_only_scope(self):
        report = build_report([{
            "label": "homepage",
            "status": "warning",
            "http_status": 200,
            "tls": {"tls_version": "TLSv1.3", "days_until_expiry": 50},
            "headers": {"header_count": 4, "missing_count": 2, "findings": []},
        }])
        self.assertIn("Read-only checks", report)
        self.assertIn("no settings or production data were changed", report)
        self.assertIn("homepage", report)


if __name__ == "__main__":
    unittest.main()
