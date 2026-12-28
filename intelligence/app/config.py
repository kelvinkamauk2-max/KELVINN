"""Environment-backed, fail-closed configuration for IronTeal Intelligence."""
from __future__ import annotations

import os


def _as_bool(value: str | None, *, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def intelligence_enabled() -> bool:
    """The intelligence API is opt-in and disabled unless explicitly enabled."""
    return _as_bool(os.getenv("IRONTEAL_INTELLIGENCE_ENABLED"), default=False)


def research_provider_name() -> str:
    return os.getenv("IRONTEAL_RESEARCH_PROVIDER", "none").strip().lower() or "none"
