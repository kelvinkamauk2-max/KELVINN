"""Request contracts for the staff Research Copilot."""
from __future__ import annotations

from pydantic import BaseModel, Field, field_validator

from .discovery import LANGUAGES
from .models import EvidenceRecord


class DiscoveryRequest(BaseModel):
    query: str = Field(min_length=3, max_length=240)
    languages: list[str] = Field(default_factory=lambda: ["en", "sw"], min_length=1, max_length=5)
    limit_per_language: int = Field(default=8, ge=1, le=10)

    @field_validator("languages")
    @classmethod
    def validate_languages(cls, values: list[str]) -> list[str]:
        if len(set(values)) != len(values):
            raise ValueError("Language codes must be unique.")
        invalid = sorted(set(values) - set(LANGUAGES))
        if invalid:
            raise ValueError(f"Unsupported language codes: {', '.join(invalid)}")
        return values


class ComparisonRequest(BaseModel):
    evidence: list[EvidenceRecord] = Field(min_length=2, max_length=12)
