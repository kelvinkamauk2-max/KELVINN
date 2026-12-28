"""Evidence-first request models. No model can mark a claim as verified."""
from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Optional

from pydantic import AnyHttpUrl, BaseModel, ConfigDict, Field, model_validator


class EditorialReviewStatus(str, Enum):
    UNREVIEWED = "unreviewed"
    CORROBORATED = "corroborated"
    DISPUTED = "disputed"
    INSUFFICIENT = "insufficient"


class EvidenceRecord(BaseModel):
    """A traceable source record; validation is not a truth or verification judgment."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=3, max_length=300)
    publisher: str = Field(min_length=2, max_length=160)
    url: AnyHttpUrl
    published_at: Optional[datetime] = None
    retrieved_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    supports_claims: list[str] = Field(default_factory=list, max_length=20)
    excerpt: Optional[str] = Field(default=None, max_length=2000)
    limitations: Optional[str] = Field(default=None, max_length=800)
    review_status: EditorialReviewStatus = EditorialReviewStatus.UNREVIEWED
    reviewed_by: Optional[str] = Field(default=None, max_length=120)
    reviewed_at: Optional[datetime] = None

    @model_validator(mode="after")
    def require_editor_for_review(self) -> "EvidenceRecord":
        if self.review_status != EditorialReviewStatus.UNREVIEWED:
            if not self.reviewed_by or not self.reviewed_at:
                raise ValueError("An editorial review status requires reviewer identity and review timestamp.")
        elif self.reviewed_by or self.reviewed_at:
            raise ValueError("Unreviewed evidence cannot carry editorial reviewer metadata.")
        return self


class EvidenceValidationResponse(BaseModel):
    accepted: bool = True
    review_status: EditorialReviewStatus = EditorialReviewStatus.UNREVIEWED
    message: str = "Evidence structure is valid; this does not verify the underlying claim."
