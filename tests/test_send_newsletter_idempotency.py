import importlib.util
import unittest
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "send-newsletter.py"
SPEC = importlib.util.spec_from_file_location("send_newsletter", SCRIPT)
send_newsletter = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(send_newsletter)


class NewsletterIdempotencyTests(unittest.TestCase):
    def setUp(self):
        self.subscriber = {"id": "subscriber-123", "email": "reader@example.com"}
        self.message = {
            "from_addr": "IronTeal Daily <digest@example.com>",
            "to_addr": "reader@example.com",
            "subject": "IronTeal Daily — 26 December 2026",
            "html_body": "<p>Today's edition</p>",
            "text_body": "Today's edition",
        }

    def fingerprint(self, **overrides):
        message = {**self.message, **overrides}
        return send_newsletter.newsletter_payload_fingerprint(
            message["from_addr"],
            message["to_addr"],
            message["subject"],
            message["html_body"],
            message["text_body"],
        )

    def test_identical_message_reuses_idempotency_key(self):
        first = self.fingerprint()
        retry = self.fingerprint()
        self.assertEqual(first, retry)
        self.assertEqual(
            send_newsletter.newsletter_idempotency_key("2026-12-26", self.subscriber, first),
            send_newsletter.newsletter_idempotency_key("2026-12-26", self.subscriber, retry),
        )

    def test_changed_message_gets_a_distinct_idempotency_key(self):
        original = self.fingerprint()
        updated = self.fingerprint(html_body="<p>Updated edition</p>", text_body="Updated edition")
        self.assertNotEqual(original, updated)
        self.assertNotEqual(
            send_newsletter.newsletter_idempotency_key("2026-12-26", self.subscriber, original),
            send_newsletter.newsletter_idempotency_key("2026-12-26", self.subscriber, updated),
        )

    def test_key_does_not_expose_subscriber_email(self):
        key = send_newsletter.newsletter_idempotency_key(
            "2026-12-26", self.subscriber, self.fingerprint()
        )
        self.assertNotIn(self.subscriber["email"], key)

    def test_payload_fingerprint_includes_recipient_and_sender(self):
        baseline = self.fingerprint()
        self.assertNotEqual(baseline, self.fingerprint(to_addr="other@example.com"))
        self.assertNotEqual(baseline, self.fingerprint(from_addr="Other <other@example.com>"))


if __name__ == "__main__":
    unittest.main()
