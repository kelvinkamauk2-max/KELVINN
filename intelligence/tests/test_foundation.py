from __future__ import annotations

import os
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from pydantic import ValidationError

from intelligence.app.config import intelligence_enabled
from intelligence.app.main import capabilities
from intelligence.app.models import EditorialReviewStatus, EvidenceRecord
from intelligence.app.providers.base import get_research_provider


class IntelligenceFoundationTests(unittest.TestCase):
    def valid_record(self, **overrides):
        values = {
            "title": "Central bank monetary policy statement",
            "publisher": "Central Bank",
            "url": "https://example.org/statement",
            "supports_claims": ["The policy rate was adjusted."],
        }
        values.update(overrides)
        return EvidenceRecord(**values)

    def test_service_is_disabled_by_default(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(intelligence_enabled())

    def test_false_flag_is_fail_closed(self):
        with patch.dict(os.environ, {"IRONTEAL_INTELLIGENCE_ENABLED": "false"}, clear=True):
            self.assertFalse(intelligence_enabled())

    def test_valid_evidence_starts_unreviewed(self):
        record = self.valid_record()
        self.assertEqual(record.review_status, EditorialReviewStatus.UNREVIEWED)
        self.assertIsNone(record.reviewed_by)

    def test_invalid_url_is_rejected(self):
        with self.assertRaises(ValidationError):
            self.valid_record(url="javascript:alert(1)")

    def test_unknown_fields_are_rejected(self):
        with self.assertRaises(ValidationError):
            self.valid_record(ai_verified=True)

    def test_review_requires_accountable_editor_and_timestamp(self):
        with self.assertRaises(ValidationError):
            self.valid_record(review_status="corroborated")

    def test_editorial_review_can_be_recorded_with_identity(self):
        record = self.valid_record(
            review_status="corroborated",
            reviewed_by="editor-123",
            reviewed_at=datetime.now(timezone.utc),
        )
        self.assertEqual(record.review_status, EditorialReviewStatus.CORROBORATED)

    def test_model_cannot_assign_verified_status(self):
        with self.assertRaises(ValidationError):
            self.valid_record(review_status="verified", reviewed_by="ai", reviewed_at=datetime.now(timezone.utc))

    def test_no_ai_provider_is_configured(self):
        self.assertIsNone(get_research_provider())

    def test_capabilities_do_not_claim_unbuilt_features_are_live(self):
        with patch.dict(os.environ, {"IRONTEAL_INTELLIGENCE_ENABLED": "true"}, clear=True):
            payload = capabilities()
        self.assertFalse(payload["production_data_access"])
        self.assertFalse(payload["publishing_access"])
        self.assertEqual(payload["capabilities"]["claim_source_comparison"]["status"], "available")
        self.assertEqual(payload["capabilities"]["multilingual_discovery"]["status"], "available")
        self.assertEqual(payload["capabilities"]["human_editorial_signoff"]["status"], "required")


if __name__ == "__main__":
    unittest.main()
