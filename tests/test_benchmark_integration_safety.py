"""Regression guards for the read-only Benchmark connection-status path."""

from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "supabase" / "functions" / "benchmark-integration" / "index.ts").read_text(
    encoding="utf-8"
)


def between(start: str, end: str) -> str:
    start_at = SOURCE.index(start)
    end_at = SOURCE.index(end, start_at)
    return SOURCE[start_at:end_at]


class BenchmarkIntegrationSafetyTests(unittest.TestCase):
    def test_admin_authentication_precedes_action_dispatch(self):
        auth_at = SOURCE.index("await requireAdmin(req);")
        parse_at = SOURCE.index("const input = await req.json();")
        action_at = SOURCE.index('if (input.action === "status")')
        self.assertLess(auth_at, parse_at)
        self.assertLess(parse_at, action_at)

    def test_status_action_does_not_sync_or_mutate_contacts(self):
        status = between(
            'if (input.action === "status") {',
            'if (input.action !== "sync_subscribers"',
        )
        self.assertNotIn('from("newsletter_subscribers")', status)
        self.assertNotIn("syncSubscribers(", status)
        self.assertNotIn("syncUnsubscribes(", status)
        self.assertNotIn('method: "POST"', status)
        self.assertNotIn('method: "PATCH"', status)

    def test_status_discovery_uses_read_only_provider_requests(self):
        discovery = between(
            "async function loadProviderSetup(",
            "async function syncSubscribers(",
        )
        self.assertIn('providerRequest("/api/contact-structure")', discovery)
        self.assertIn('"/lists/all"', discovery)
        self.assertNotIn("method:", discovery)
        self.assertNotIn('from("newsletter_subscribers")', discovery)

    def test_subscriber_sync_requires_explicit_consent_evidence(self):
        sync = between(
            "async function syncSubscribers(",
            "async function syncUnsubscribes(",
        )
        for required_filter in (
            '.eq("status", "subscribed")',
            '.not("consent_at", "is", null)',
            '.not("consent_source", "is", null)',
            '.not("token", "is", null)',
        ):
            self.assertIn(required_filter, sync)

    def test_unsubscribe_sync_only_selects_unsubscribed_records(self):
        sync = between(
            "async function syncUnsubscribes(",
            "Deno.serve(async (req) =>",
        )
        self.assertIn('.eq("status", "unsubscribed")', sync)
        self.assertIn('method: "PATCH"', sync)
        self.assertIn('primary: "Inactive"', sync)
        self.assertIn('secondary: "Unsubscribe"', sync)

    def test_sync_batch_size_is_capped_at_twenty_five(self):
        self.assertIn("Math.min(input.limit, 25)", SOURCE)


if __name__ == "__main__":
    unittest.main()
