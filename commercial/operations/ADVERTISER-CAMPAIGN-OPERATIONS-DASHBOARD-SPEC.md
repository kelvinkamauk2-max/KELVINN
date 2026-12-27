# IronTeal Campaign Operations Dashboard — Product Specification

**Status:** Proposed, offline design specification  
**Prepared:** 27 December 2026  
**Repository workstream:** `feature/advertiser-campaign-reporting`  
**Production status:** Not connected; no UI or production integration implemented by this document.

## 1. Purpose

Define an admin-only campaign operations workspace that takes a sponsorship **after written booking confirmation** through approval, production, delivery evidence, measurement and client-ready reporting.

The dashboard is an operational layer for confirmed sponsorships, not a prospecting tool, payment processor, editorial CMS, ad server or analytics platform. It must make the status of each deliverable and the evidence supporting it visible without implying that an action occurred when it has not.

The existing offline evidence register and report generator remain the portable record and report-generation baseline. The future dashboard should reuse their schema, validation rules and report mapping rather than create a competing campaign record format.

## 2. Product principles

1. **Confirmed booking only:** a proposal, verbal expression of interest or draft is not a campaign. A campaign enters this workspace only after an authorised person records written acceptance and the agreed commercial reference.
2. **Evidence before status:** approval, publication, delivery and metrics require traceable evidence. A status cannot be advanced by a label change alone.
3. **Editorial independence:** advertiser approval is not editorial approval. Sponsored material must be labelled and remain subject to editorial standards, factual checks and the right to reject or correct.
4. **No invented performance:** missing measurements are shown as “Not measured for this campaign”, never as zero or an estimate.
5. **Least privilege:** administrative access only; roles determine who may prepare, review, approve and close records.
6. **Reversible and isolated:** any future implementation is additive, feature-flagged, independently testable and capable of being disabled without affecting the existing Revenue Hub or website.
7. **Human-controlled external actions:** no automatic advertiser emails, publication, payment capture, newsletter sends or ad activation in the first release.

## 3. Users and permissions

| Role | View | Create campaign | Edit working details | Record approvals | Mark delivered | Finalise report |
|---|---|---|---|---|---|---|
| Commercial admin | All campaigns | Yes | Yes | Commercial scope only | With evidence | Yes |
| Editorial reviewer | Assigned campaign materials | No | Editorial notes/material review | Editorial decision only | No | Review content only |
| Campaign operator | Assigned campaigns | No | Operational fields/evidence | No | Propose delivery; admin confirms | Prepare draft |
| Read-only reviewer | Permitted campaign records | No | No | No | No | View approved report |

**Initial implementation recommendation:** one admin-only role if existing role infrastructure cannot safely support the finer permissions. Do not broaden current Revenue Hub privileges merely to support this feature.

## 4. Information architecture

### A. Campaign overview

A searchable table with:
- Campaign reference and advertiser
- Sponsorship category and package
- Campaign start/end dates
- Commercial confirmation and payment verification state
- Current lifecycle stage
- Deliverable completion count (for example, 2 of 3)
- Next action, owner and due date
- Exceptions/blockers
- Last updated timestamp

Filters: lifecycle stage, advertiser/category, owner, due date, delivery status, payment state and campaigns with missing evidence.

Summary tiles must be counts only, not claims about audience or revenue performance: active campaigns, awaiting approvals, due soon, blocked, awaiting report and completed.

### B. Campaign workspace

Tabs or clearly separated sections:
1. **Overview** — booking summary, dates, package, owners and current blockers.
2. **Agreement** — accepted proposal/contract reference, agreed price/currency, deliverables, placement windows, cancellation and make-good terms.
3. **Approvals** — commercial confirmation, advertiser creative approval, editorial review and compliance review as separate decision records.
4. **Production** — copy/creative versions, owner, checklist and due dates.
5. **Delivery** — each placement, scheduled/live dates, URL/location, evidence and exceptions.
6. **Measurement** — sourced metrics with period, definition, provider and limitations.
7. **Report** — generated draft, internal review, approved final version and share status.
8. **Activity history** — append-only log of meaningful state changes and evidence additions.

### C. Deliverable detail

Each deliverable has its own status and evidence. A campaign is not marked complete merely because one item is delivered.

Supported initial deliverable types:
- Sponsored story
- Newsletter sponsor block
- Display placement
- Other (requires a clear description and delivery definition)

## 5. Campaign lifecycle

Campaign-level stages:
1. `confirmed`
2. `awaiting_materials`
3. `in_approval`
4. `ready_for_production`
5. `in_production`
6. `delivering`
7. `measurement`
8. `report_review`
9. `completed`

Exceptional terminal/paused states:
- `on_hold` — reason, owner and next review date required.
- `cancelled` — reason and authorised decision evidence required.
- `disputed` — unresolved scope, delivery or measurement issue; cannot be completed.

Campaign stage is derived from deliverable and approval states where possible. Manual overrides require a reason and audit entry.

Deliverable states:
- `planned`
- `awaiting_advertiser_materials`
- `awaiting_advertiser_approval`
- `awaiting_editorial_review`
- `approved`
- `in_production`
- `scheduled`
- `published`
- `delivered`
- `blocked`
- `cancelled`

A delivered state requires evidence that the agreed deliverable was actually supplied or made live. A publication URL alone may be insufficient for time-limited placements; start/end evidence is required.

## 6. Required campaign data

### Booking record
- Immutable campaign ID
- Advertiser legal/display name and category
- Authorised contact name, role and contact route (minimum necessary data)
- Accepted proposal/agreement reference and its evidence location
- Acceptance date and confirming admin
- Agreed currency, amount, taxes/fees treatment and payment terms
- Payment verification state and evidence reference (not card or credential data)
- Campaign period, deliverable dates and time zone
- Named commercial owner and operational owner
- Cancellation, revision and make-good terms

### Deliverable record
- Unique deliverable ID and type
- Agreed description/specification
- Quantity, date/window and placement location
- Required assets/copy and responsible owner
- Advertiser approval decision, approver, date and evidence
- Editorial decision, reviewer, date and evidence
- Final creative/copy version reference
- Delivery status, actual dates, destination URL/location
- Delivery evidence reference(s)
- Exceptions, corrections, replacement or make-good notes

### Measurement record
- Metric name and numeric value
- Unit and definition
- Provider/source and evidence reference
- Measurement start/end timestamps
- Capture timestamp
- Attribution method and limitations
- No metric record means “Not measured”; it does not mean zero.

## 7. Approval model

Approvals must be separate records and must never overwrite each other.

- **Commercial confirmation:** verifies accepted scope, price, dates, terms and authorised acceptance.
- **Payment verification:** records confirmation through the authorised finance process. It is not a payment gateway.
- **Advertiser creative approval:** confirms the advertiser has reviewed the supplied version. Store version reference and dated evidence.
- **Editorial review:** independent decision by IronTeal. Outcomes: approved, changes requested or rejected.
- **Compliance review:** required only when category, claims or applicable policy warrant it; reviewer records the basis.

Production can start only when all required approvals are satisfied. An advertiser's approval cannot bypass editorial review. Material changes after approval invalidate the relevant approval and return the deliverable to the appropriate review state.

## 8. Dashboard actions and guardrails

Allowed in the proposed first release:
- Create a campaign from a confirmed agreement.
- Add or update deliverables, owners and due dates.
- Attach evidence references and dated decisions.
- Record exceptions and make-good actions.
- Add sourced measurements.
- Validate a campaign record.
- Generate a report draft from the validated evidence register.
- Mark a report internally reviewed and record a manual share confirmation.

Not allowed in the first release:
- Send email, WhatsApp, SMS or newsletter content.
- Publish, schedule or edit public stories.
- Activate or rotate advertisements.
- Charge, refund or reconcile payments automatically.
- Change rates, inventory, subscriber records or prospect stages.
- Install tracking pixels/cookies or third-party analytics.
- Change existing auth, RLS, Supabase schema/data or publishing schedules.

All external actions remain manual and separately authorised.

## 9. Validation and completion rules

A campaign cannot move to `confirmed` unless accepted agreement evidence, commercial owner, agreed amount/currency, campaign period and at least one deliverable exist.

A deliverable cannot move to `approved` unless required advertiser and editorial decisions are recorded with version-specific evidence.

A deliverable cannot move to `published` unless its final approved version, HTTPS destination URL and publication timestamp exist.

A time-limited display placement cannot move to `delivered` until the full agreed window has elapsed and start/end evidence is recorded, or an authorised make-good/exception is recorded.

A campaign cannot move to `report_review` until each deliverable is delivered or explicitly cancelled/waived under the written agreement, and all deviations are explained.

A report cannot be marked final until:
- The evidence register passes validation.
- Each delivered item has required delivery evidence.
- Every numeric metric has source, period and definition.
- Missing measurements are explicitly labelled.
- A reviewer confirms the report matches the agreement and delivery record.

A campaign cannot be marked `completed` while material disputes, unfulfilled deliverables or unresolved make-goods remain.

## 10. Audit and data integrity

- Append-only activity history for status transitions, approvals, evidence additions/removals, report generation and finalisation.
- Store actor, timestamp, previous state, new state and reason.
- Never silently delete approval or delivery history; corrections create a superseding entry.
- Preserve original creative version references.
- Use stable campaign/deliverable IDs across the register and report.
- Do not store passwords, API keys, payment card details or unnecessary personal data.
- Use controlled evidence references rather than public links for confidential documents.
- Use server-side authorization and row-level protection if/when a database implementation is separately approved; client-side hiding is not security.

## 11. Non-functional requirements

- Accessible keyboard navigation, visible focus and labelled controls.
- Responsive at mobile and desktop widths without introducing animation or changing the existing site's visual design.
- Clear empty, loading, validation-error and permission-denied states.
- Dates stored consistently (UTC timestamps plus explicit campaign timezone for display).
- Safe text rendering; no unsanitised HTML from advertiser-supplied content.
- Idempotent report generation; no silent overwrite of an existing final report.
- Exportable portable evidence register and Markdown report.
- No dependency on external integrations for core campaign record access.

## 12. Acceptance criteria

1. An unconfirmed prospect or proposal cannot be created as a confirmed campaign without written acceptance evidence.
2. Each campaign contains one or more separately tracked deliverables.
3. Commercial, advertiser, editorial and compliance decisions remain distinct.
4. Required approvals and evidence block invalid transitions.
5. Each delivered item exposes its actual date/window and evidence references.
6. Missing metrics render as “Not measured for this campaign.”
7. Unsupported or unsourced metrics fail validation.
8. A valid campaign register generates a report without re-entering booking, approval, delivery or metric information.
9. The activity history records every meaningful transition and correction.
10. A campaign with unresolved material delivery issues cannot be completed.
11. No external send, publication, payment, ad activation or production mutation occurs from the dashboard.
12. The feature can be disabled without affecting the existing Revenue Hub, website, subscribers, Supabase data or daily publishing workflow.

## 13. Delivery phases (future implementation)

- **Phase 0 — Design and offline validation:** finalise lifecycle, fields, permission matrix, sample records and acceptance tests.
- **Phase 1 — Isolated prototype:** local/mock-data dashboard only; no production credentials or network calls.
- **Phase 2 — Security and usability review:** permission tests, state-transition tests, keyboard/mobile review and export/report verification.
- **Phase 3 — Integration proposal:** separately review data ownership, migration, RLS, feature flag, rollback and production test plan. Requires explicit approval before any production connection.

## 14. Open decisions before implementation

- Whether payment verification is a hard gate for production or only for campaign completion, based on approved commercial terms.
- Whether each campaign may have multiple advertiser approvers and multiple editorial reviewers.
- Whether report sharing is recorded manually or integrated later (first release: manual only).
- Evidence storage location and retention policy.
- Whether campaign time zone defaults to Africa/Nairobi but can be overridden per agreement.

Until these decisions are resolved, use the defaults and guardrails in this document; do not invent operational policy.
