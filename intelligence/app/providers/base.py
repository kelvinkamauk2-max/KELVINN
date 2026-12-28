"""Provider contract. Concrete AI providers are added behind this interface later."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class ResearchResult:
    summary: str
    evidence_ids: tuple[str, ...]
    model_name: str
    provider_name: str


class ResearchProvider(Protocol):
    async def research(self, query: str) -> ResearchResult:
        """Return a draft research result with traceable evidence identifiers."""
        ...


def get_research_provider() -> None:
    """No provider is wired in this foundation release; fail closed by design."""
    return None
