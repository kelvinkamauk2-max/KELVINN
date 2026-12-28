"""Editor-only, evidence-first research API. No publishing or production-data access."""
from __future__ import annotations

import asyncio
import os

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .auth import StaffPrincipal, require_editor, require_research_access
from .comparison import compare_evidence
from .config import intelligence_enabled, research_provider_name
from .discovery import discover_sources
from .models import EvidenceRecord, EvidenceValidationResponse
from .providers.base import get_research_provider
from .schemas import ComparisonRequest, DiscoveryRequest

app = FastAPI(
    title="IronTeal Intelligence",
    version="0.2.0",
    description="Editor-only evidence-first research assistance. Never connected to publishing.",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

_origins = [x.strip() for x in os.getenv(
    "INTELLIGENCE_ALLOWED_ORIGINS",
    "https://ironteal.pages.dev",
).split(",") if x.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


_MAX_REQUEST_BYTES = 64 * 1024


@app.middleware("http")
async def limit_request_size_and_private_caching(request, call_next):
    """Reject oversized JSON requests and prevent private research responses caching."""
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            size = int(content_length)
        except ValueError:
            return JSONResponse({"detail": "Invalid Content-Length."}, status_code=400)
        if size > _MAX_REQUEST_BYTES:
            return JSONResponse({"detail": "Request body exceeds the 64 KB limit."}, status_code=413)
    response = await call_next(request)
    if request.url.path.startswith("/v1/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/healthz", include_in_schema=False)
def health() -> dict[str, str]:
    return {"status": "ok", "service": "ironteal-intelligence", "mode": "isolated"}


@app.get("/v1/capabilities")
def capabilities() -> dict[str, object]:
    enabled = intelligence_enabled()
    return {
        "service_enabled": enabled,
        "provider": research_provider_name() if get_research_provider() is not None else "none",
        "capabilities": {
            "research_copilot": {"status": "editor_only" if enabled else "disabled"},
            "source_discovery": {"status": "available" if enabled else "disabled"},
            "claim_source_comparison": {"status": "available" if enabled else "disabled"},
            "multilingual_discovery": {"status": "available" if enabled else "disabled"},
            "ai_synthesis": {"status": "provider_not_configured"},
            "human_editorial_signoff": {"status": "required"},
        },
        "publishing_access": False,
        "production_data_access": False,
    }


@app.get("/v1/me")
async def who_am_i(staff: StaffPrincipal = Depends(require_editor)) -> dict[str, str]:
    return {"user_id": staff.user_id, "email": staff.email or "", "role": staff.role}


@app.post("/v1/research/discover")
async def research_discover(
    request: DiscoveryRequest,
    staff: StaffPrincipal = Depends(require_research_access),
) -> dict[str, object]:
    if not intelligence_enabled():
        raise HTTPException(status_code=503, detail="IronTeal Intelligence is disabled.")
    tasks = [discover_sources(request.query, language, request.limit_per_language) for language in request.languages]
    results = await asyncio.gather(*tasks, return_exceptions=True)
    sources = []
    errors = []
    seen = set()
    for language, result in zip(request.languages, results):
        if isinstance(result, Exception):
            errors.append({"language": language, "message": "Source discovery failed for this language."})
            continue
        for source in result:
            if source.url in seen:
                continue
            seen.add(source.url)
            sources.append(source.__dict__)
    return {
        "query": request.query,
        "requested_by": staff.user_id,
        "sources": sources,
        "errors": errors,
        "notice": "Discovery results are leads, not verified facts. Open original sources and review evidence before use.",
    }


@app.post("/v1/evidence/compare")
async def evidence_compare(
    request: ComparisonRequest,
    staff: StaffPrincipal = Depends(require_research_access),
) -> dict[str, object]:
    if not intelligence_enabled():
        raise HTTPException(status_code=503, detail="IronTeal Intelligence is disabled.")
    return {
        "requested_by": staff.user_id,
        "comparisons": [pair.__dict__ for pair in compare_evidence(request.evidence)],
        "notice": "Textual overlap and differences are navigation aids, not proof of agreement, contradiction or truth. Human editorial review is required.",
    }


@app.post("/v1/evidence/validate", response_model=EvidenceValidationResponse)
async def validate_evidence(
    record: EvidenceRecord,
    staff: StaffPrincipal = Depends(require_research_access),
) -> EvidenceValidationResponse:
    if not intelligence_enabled():
        raise HTTPException(status_code=503, detail="IronTeal Intelligence is disabled.")
    return EvidenceValidationResponse()
