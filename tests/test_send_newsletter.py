import importlib.util
import sys
import unittest
from pathlib import Path
from unittest import mock


SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "send-newsletter.py"
SPEC = importlib.util.spec_from_file_location("send_newsletter", SCRIPT)
send_newsletter = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(send_newsletter)


class NewsletterIdempotencyTests(unittest.TestCase):
    def test_key_is_stable_for_same_edition_and_subscriber(self):
        subscriber = {"id": "subscriber-123", "email": "reader@example.com"}
        first = send_newsletter.newsletter_idempotency_key("2026-12-24", subscriber)
        second = send_newsletter.newsletter_idempotency_key("2026-12-24", subscriber)
        self.assertEqual(first, second)
        self.assertLessEqual(len(first), 256)
        self.assertNotIn("reader@example.com", first)

    def test_key_changes_for_different_subscribers_or_editions(self):
        first = send_newsletter.newsletter_idempotency_key(
            "2026-12-24", {"id": "subscriber-123"}
        )
        other_subscriber = send_newsletter.newsletter_idempotency_key(
            "2026-12-24", {"id": "subscriber-456"}
        )
        other_day = send_newsletter.newsletter_idempotency_key(
            "2026-12-25", {"id": "subscriber-123"}
        )
        self.assertNotEqual(first, other_subscriber)
        self.assertNotEqual(first, other_day)

    def test_resend_request_includes_idempotency_header(self):
        captured = {}

        class Response:
            is_success = True
            def json(self):
                return {"id": "email-accepted-123"}

        class HttpxStub:
            @staticmethod
            def post(url, **kwargs):
                captured["url"] = url
                captured.update(kwargs)
                return Response()

        with mock.patch.dict(sys.modules, {"httpx": HttpxStub}):
            message_id = send_newsletter.send_resend(
                "test-key", "IronTeal <news@example.com>", "reader@example.com",
                "IronTeal Daily", "<p>Hello</p>", "Hello",
                "iron-daily-newsletter:2026-12-24:abc",
            )
        self.assertEqual(message_id, "email-accepted-123")
        self.assertEqual(
            captured["headers"]["Idempotency-Key"],
            "iron-daily-newsletter:2026-12-24:abc",
        )


if __name__ == "__main__":
    unittest.main()
