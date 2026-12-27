#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const allowedCategories = new Set(["technology_fintech", "business_professional", "tourism_education_lifestyle", "other"]);
const allowedTypes = new Set(["sponsored_story", "newsletter_sponsor_block", "display_placement", "other"]);
const allowedStatuses = new Set(["planned", "awaiting_approval", "approved", "in_production", "published", "delivered", "cancelled"]);
const allowedEvidence = new Set(["publication_url", "screenshot_reference", "delivery_log", "newsletter_archive", "analytics_export", "approval_record", "other"]);

function isDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
function isDateTime(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) && /^\d{4}-\d{2}-\d{2}T/.test(value);
}
function fail(errors, message) { errors.push(message); }
function validate(record) {
  const errors = [];
  if (!record || typeof record !== "object" || Array.isArray(record)) return ["Register must be a JSON object."];
  if (typeof record.campaign_id !== "string" || !/^[A-Z0-9][A-Z0-9_-]{2,63}$/.test(record.campaign_id)) fail(errors, "campaign_id must be a 3-64 character uppercase identifier.");
  if (!record.advertiser || typeof record.advertiser.organisation !== "string" || record.advertiser.organisation.trim().length < 2) fail(errors, "advertiser.organisation is required.");
  if (!record.advertiser || !allowedCategories.has(record.advertiser.category)) fail(errors, "advertiser.category is invalid.");
  const period = record.campaign_period;
  if (!period || !isDate(period.start_date) || !isDate(period.end_date) || period.start_date > period.end_date) fail(errors, "campaign_period must contain valid dates with start_date <= end_date.");
  if (typeof record.currency !== "string" || !/^[A-Z]{3}$/.test(record.currency)) fail(errors, "currency must be a three-letter uppercase code.");
  if (!Array.isArray(record.deliverables) || record.deliverables.length === 0) {
    fail(errors, "At least one deliverable is required.");
    return errors;
  }
  const ids = new Set();
  for (const [index, item] of record.deliverables.entries()) {
    const label = `deliverables[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) { fail(errors, `${label} must be an object.`); continue; }
    if (typeof item.deliverable_id !== "string" || !/^[A-Z0-9][A-Z0-9_-]{1,63}$/.test(item.deliverable_id)) fail(errors, `${label}.deliverable_id is invalid.`);
    else if (ids.has(item.deliverable_id)) fail(errors, `Duplicate deliverable_id: ${item.deliverable_id}.`);
    else ids.add(item.deliverable_id);
    if (!allowedTypes.has(item.type)) fail(errors, `${label}.type is invalid.`);
    if (!allowedStatuses.has(item.status)) fail(errors, `${label}.status is invalid.`);
    if (typeof item.description !== "string" || item.description.trim().length < 3) fail(errors, `${label}.description is required.`);
    if (["approved", "in_production", "published", "delivered"].includes(item.status)) {
      if (!item.approval || item.approval.decision !== "approved" || !isDate(item.approval.date) || typeof item.approval.evidence_ref !== "string" || !item.approval.evidence_ref.trim()) fail(errors, `${label} requires a dated approval record before ${item.status}.`);
    }
    if (["published", "delivered"].includes(item.status)) {
      if (!item.publication || typeof item.publication.url !== "string" || !/^https:\/\//i.test(item.publication.url) || !isDateTime(item.publication.published_at)) fail(errors, `${label} requires an HTTPS publication URL and publication timestamp.`);
    }
    if (item.publication && item.publication.url && !/^https:\/\//i.test(item.publication.url)) fail(errors, `${label}.publication.url must use HTTPS.`);
    if (item.publication && item.publication.published_at && !isDateTime(item.publication.published_at)) fail(errors, `${label}.publication.published_at must be a date-time.`);
    if (item.approval && item.approval.decision === "approved" && (!isDate(item.approval.date) || typeof item.approval.evidence_ref !== "string" || !item.approval.evidence_ref.trim())) fail(errors, `${label}.approval requires a valid date and evidence_ref.`);
    if (item.delivery_evidence !== undefined && !Array.isArray(item.delivery_evidence)) fail(errors, `${label}.delivery_evidence must be an array.`);
    for (const [eIndex, evidence] of (Array.isArray(item.delivery_evidence) ? item.delivery_evidence : []).entries()) {
      if (!evidence || !allowedEvidence.has(evidence.kind) || typeof evidence.reference !== "string" || !evidence.reference.trim() || !isDateTime(evidence.recorded_at)) fail(errors, `${label}.delivery_evidence[${eIndex}] is incomplete or invalid.`);
      if (evidence && evidence.kind === "publication_url" && !/^https:\/\//i.test(evidence.reference)) fail(errors, `${label}.delivery_evidence[${eIndex}] publication URL must use HTTPS.`);
    }
    if (item.metrics !== undefined && !Array.isArray(item.metrics)) fail(errors, `${label}.metrics must be an array.`);
    for (const [mIndex, metric] of (Array.isArray(item.metrics) ? item.metrics : []).entries()) {
      if (!metric || typeof metric.name !== "string" || !metric.name.trim() || typeof metric.value !== "number" || !Number.isFinite(metric.value) || metric.value < 0 || typeof metric.source_ref !== "string" || !metric.source_ref.trim() || !isDateTime(metric.measured_at)) fail(errors, `${label}.metrics[${mIndex}] requires a non-negative numeric value, source_ref and measured_at.`);
    }
  }
  if (record.record_updated_at !== undefined && record.record_updated_at !== null && !isDateTime(record.record_updated_at)) fail(errors, "record_updated_at must be a date-time or null.");
  return errors;
}

if (require.main === module) {
  const input = process.argv[2];
  if (!input) {
    process.stderr.write("Usage: node scripts/validate-advertiser-evidence.js <register.json>\n");
    process.exitCode = 2;
  } else {
    try {
      const register = JSON.parse(fs.readFileSync(path.resolve(input), "utf8"));
      const errors = validate(register);
      if (errors.length) {
        process.stderr.write(errors.map((e) => `- ${e}`).join("\n") + "\n");
        process.exitCode = 1;
      } else {
        process.stdout.write(`Evidence register valid: ${register.campaign_id} (${register.deliverables.length} deliverable(s)).\n`);
      }
    } catch (error) {
      process.stderr.write(`Unable to validate register: ${error.message}\n`);
      process.exitCode = 1;
    }
  }
}
module.exports = { validate };
