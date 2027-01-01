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
    def setUp(self):
        self.subscriber = {"id": "subscriber-123", "email": "reader@example.com"}
        self.fingerprint = send_newsletter.newsletter_payload_fingerprint(
            "IronTeal <news@example.com>",
            "reader@example.com",
            "IronTeal Daily",
            "<p>Hello</p>",
            "Hello",
        )

    def test_key_is_stable_for_same_edition_subscriber_and_payload(self):
        first = send_newsletter.newsletter_idempotency_key(
            "2026-12-24", self.subscriber, self.fingerprint
        )
        second = send_newsletter.newsletter_idempotency_key(
            "2026-12-24", self.subscriber, self.fingerprint
        )
        self.assertEqual(first, second)
        self.assertLessEqual(len(first), 256)
        self.assertNotIn("reader@example.com", first)

    def test_key_changes_for_different_subscribers_editions_or_payloads(self):
        first = send_newsletter.newsletter_idempotency_key(
            "2026-12-24", self.subscriber, self.fingerprint
        )
        other_subscriber = send_newsletter.newsletter_idempotency_key(
            "2026-12-24", {"id": "subscriber-456"}, self.fingerprint
        )
        other_day = send_newsletter.newsletter_idempotency_key(
            "2026-12-25", self.subscriber, self.fingerprint
        )
        changed_payload = send_newsletter.newsletter_payload_fingerprint(
            "IronTeal <news@example.com>",
            "reader@example.com",
            "IronTeal Daily",
            "<p>Updated</p>",
            "Updated",
        )
        changed_message = send_newsletter.newsletter_idempotency_key(
            "2026-12-24", self.subscriber, changed_payload
        )
        self.assertNotEqual(first, other_subscriber)
        self.assertNotEqual(first, other_day)
        self.assertNotEqual(first, changed_message)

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
                "iron-daily-newsletter:2026-12-24:abc:payload",
            )
        self.assertEqual(message_id, "email-accepted-123")
        self.assertEqual(
            captured["headers"]["Idempotency-Key"],
            "iron-daily-newsletter:2026-12-24:abc:payload",
        )


    def test_digest_html_includes_the_storys_matching_cover(self):
        body = send_newsletter.digest_html(
            "29 December 2026", "Today's edition", [],
            [{
                "url": "https://ironteal.pages.dev/stories/story-1.html",
                "title": "A verified story", "author_name": "IronTeal", "category": "World",
                "cover_url": "https://ironteal.pages.dev/covers/story-story-1.jpg",
                "cover_alt": "A matching story photograph",
            }],
            "https://ironteal.pages.dev/unsubscribe.html",
        )
        self.assertIn('src="https://ironteal.pages.dev/covers/story-story-1.jpg"', body)
        self.assertIn('alt="A matching story photograph"', body)

    def test_newsletter_story_consumes_three_value_cover_result_and_preserves_attribution(self):
        class Builder:
            @staticmethod
            def story_cover(site, story, manifest):
                return (
                    "https://ironteal.pages.dev/covers/story-1.jpg",
                    "A matching cover photograph",
                    {
                        "creator": "Biso",
                        "license": "CC BY 4.0",
                        "landing": "https://commons.wikimedia.org/wiki/File:Story.jpg",
                        "license_url": "https://creativecommons.org/licenses/by/4.0/",
                    },
                )

        story = send_newsletter.build_newsletter_story(
            Builder,
            Path("."),
            {"id": "story-1", "title": "A verified story", "category": "World"},
            {},
        )
        self.assertEqual(story["cover_creator"], "Biso")
        self.assertEqual(story["cover_license"], "CC BY 4.0")
        self.assertEqual(story["cover_source_url"], "https://commons.wikimedia.org/wiki/File:Story.jpg")
        self.assertEqual(story["cover_license_url"], "https://creativecommons.org/licenses/by/4.0/")
        self.assertIn("story-1.html", story["url"])

    def test_digest_html_and_text_include_photo_credit_and_license_links(self):
        story = {
            "url": "https://ironteal.pages.dev/stories/story-1.html",
            "title": "A verified story",
            "author_name": "IronTeal",
            "category": "World",
            "cover_url": "https://ironteal.pages.dev/covers/story-1.jpg",
            "cover_alt": "A matching cover photograph",
            "cover_creator": "Biso",
            "cover_license": "CC BY 4.0",
            "cover_source_url": "https://commons.wikimedia.org/wiki/File:Story.jpg",
            "cover_license_url": "https://creativecommons.org/licenses/by/4.0/",
        }
        html_body = send_newsletter.digest_html(
            "01 January 2027", "Today's edition", [], [story],
            "https://ironteal.pages.dev/unsubscribe.html",
        )
        text_body = send_newsletter.digest_text(
            "01 January 2027", "Today's edition", [], [story],
            "https://ironteal.pages.dev/unsubscribe.html",
        )
        self.assertIn("Biso", html_body)
        self.assertIn("CC BY 4.0", html_body)
        self.assertIn(story["cover_source_url"], html_body)
        self.assertIn(story["cover_license_url"], html_body)
        self.assertIn("Photo: Biso", text_body)
        self.assertIn(story["cover_source_url"], text_body)


if __name__ == "__main__":
    unittest.main()
