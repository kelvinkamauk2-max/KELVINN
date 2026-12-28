"""Private, opt-in API foundation for IronTeal's future editorial intelligence."""
from __future__ import annotations

from fastapi import FastAPI, HTTPException

from .config import intelligence_enabled, research_provider_name
from .models import EvidenceRecord, EvidenceValidationResponse
from .providers.base import get_research_provider

app = FastAPI(
    title="IronTeal Intelligence",
    version="0.1.0",
    description="Evidence-first editorial assistance. Not connected to production publishing.",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


@app.get("/healthz", include_in_schema=False)
def health() -> dict[str, str]:
    return {"status": "ok", "service": "ironteal-intelligence", "mode": "isolated"}


@app.get("/v1/capabilities")
def capabilities() -> dict[str, object]:
    enabled = intelligence_enabled()
    provider_ready = get_research_provider() is not None
    return {
        "service_enabled": enabled,
        "provider": research_provider_name() if provider_ready else "none",
        "capabilities": {
            "research_copilot": {"status": "disabled" if not enabled or not provider_ready else "provider_ready"},
            "claim_source_comparison": {"status": "planned"},
            "multilingual_discovery": {"status": "planned"},
            "human_editorial_signoff": {"status": "required"},
        },
        "publishing_access": False,
        "production_data_access": False,
    }


@app.post("/v1/evidence/validate", response_model=EvidenceValidationResponse)
def validate_evidence(record: EvidenceRecord) -> EvidenceValidationResponse:
    if not intelligence_enabled():
        raise HTTPException(status_code=503, detail="IronTeal Intelligence is disabled.")
    # This endpoint validates structure only. It neither persists evidence nor verifies claims.
    return EvidenceValidationResponse()
