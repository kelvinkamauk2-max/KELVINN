"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { validate } = require("../scripts/validate-advertiser-evidence");

const samplePath = path.join(__dirname, "../commercial/operations/examples/advertiser-campaign-evidence.example.json");
const sample = JSON.parse(fs.readFileSync(samplePath, "utf8"));
assert.deepEqual(validate(sample), [], "example register should be valid");

const approved = structuredClone(sample);
approved.deliverables[0].status = "approved";
approved.deliverables[0].approval = { decision: "approved", date: "2026-12-01", evidence_ref: "approval-log-001" };
assert.deepEqual(validate(approved), [], "approved deliverable with evidence should be valid");

const noApproval = structuredClone(approved);
noApproval.deliverables[0].approval = null;
assert.ok(validate(noApproval).some((e) => e.includes("requires a dated approval")));

const publishedNoUrl = structuredClone(approved);
publishedNoUrl.deliverables[0].status = "published";
publishedNoUrl.deliverables[0].publication = { url: "http://example.com/story", published_at: "2026-12-02T10:00:00Z" };
assert.ok(validate(publishedNoUrl).some((e) => e.includes("HTTPS publication URL")));

const delivered = structuredClone(approved);
delivered.deliverables[0].status = "delivered";
delivered.deliverables[0].publication = { url: "https://example.com/story", published_at: "2026-12-02T10:00:00Z" };
delivered.deliverables[0].metrics = [{ name: "views", value: -1, source_ref: "analytics.csv", measured_at: "2026-12-08T10:00:00Z" }];
assert.ok(validate(delivered).some((e) => e.includes("non-negative numeric value")));

const duplicate = structuredClone(sample);
duplicate.deliverables.push(structuredClone(duplicate.deliverables[0]));
assert.ok(validate(duplicate).some((e) => e.includes("Duplicate deliverable_id")));

const invalidPeriod = structuredClone(sample);
invalidPeriod.campaign_period.start_date = "2026-12-09";
invalidPeriod.campaign_period.end_date = "2026-12-01";
assert.ok(validate(invalidPeriod).some((e) => e.includes("start_date <= end_date")));

process.stdout.write("Advertiser evidence register tests passed.\n");
