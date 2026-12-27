#!/usr/bin/env node
"use strict";

// Offline report generator. Accepts either the legacy report-input JSON or the
// campaign evidence register. It never connects to IronTeal or external services.

const fs = require("node:fs");
const path = require("node:path");
const { validate: validateEvidenceRegister } = require("./validate-advertiser-evidence");

const METRICS = [
  ["page_views", "Page views"],
  ["unique_visitors", "Unique visitors"],
  ["newsletter_delivered", "Newsletter delivered"],
  ["newsletter_clicks", "Newsletter clicks"],
  ["display_impressions", "Display impressions"],
  ["leads_or_sales", "Leads / sales"]
];

const METRIC_ALIASES = {
  page_views: "page_views", "page views": "page_views", views: "page_views",
  unique_visitors: "unique_visitors", "unique visitors": "unique_visitors",
  newsletter_delivered: "newsletter_delivered", "newsletter delivered": "newsletter_delivered",
  newsletter_clicks: "newsletter_clicks", "newsletter clicks": "newsletter_clicks",
  display_impressions: "display_impressions", "display impressions": "display_impressions",
  leads_or_sales: "leads_or_sales", "leads / sales": "leads_or_sales", leads: "leads_or_sales", sales: "leads_or_sales"
};

function fail(message) { throw new Error(message); }

function clean(value, field, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) fail("Missing required field: " + field);
    return "";
  }
  if (typeof value !== "string") fail(field + " must be a string.");
  const result = value.trim();
  if (required && !result) fail("Missing required field: " + field);
  return result.replace(/[\r\n]+/g, " ");
}

function cell(value) {
  return String(value || "").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
}

function safeUrl(value, field, required = false) {
  const raw = clean(value, field, required);
  if (!raw) return "";
  let parsed;
  try { parsed = new URL(raw); } catch (_) { fail(field + " must be a valid URL."); }
  if (!["http:", "https:"].includes(parsed.protocol)) fail(field + " must use http or https.");
  return parsed.href;
}

function metricValue(metric, name) {
  if (!metric || metric.value === null || metric.value === undefined || metric.value === "") return "Not measured for this campaign";
  if (typeof metric.value !== "number" || !Number.isFinite(metric.value) || metric.value < 0) fail(name + " value must be a non-negative number or omitted.");
  return String(metric.value);
}

function fromEvidenceRegister(register) {
  const registerErrors = validateEvidenceRegister(register);
  if (registerErrors.length) fail("Evidence register is invalid:\\n" + registerErrors.join("\\n"));
  const period = register.campaign_period || {};
  const start = period.start_date || "";
  const end = period.end_date || "";
  const metrics = {};
  const additionalMetrics = [];
  const evidenceLinks = [];
  const deliverables = (register.deliverables || []).map((item) => {
    const approval = item.approval;
    const publication = item.publication;
    const references = [];
    if (approval && approval.evidence_ref) references.push("Approval: " + approval.evidence_ref + (approval.date ? " (" + approval.date + ")" : ""));
    for (const evidence of item.delivery_evidence || []) {
      references.push(evidence.kind + ": " + evidence.reference);
      if (evidence.kind === "publication_url" && /^https:\/\//i.test(evidence.reference)) {
        evidenceLinks.push({label: item.deliverable_id + " — " + evidence.kind, url: evidence.reference});
      }
    }
    if (publication && publication.url) {
      evidenceLinks.push({label: item.deliverable_id + " — published item", url: publication.url});
    }
    let status = "Pending";
    if (item.status === "published" || item.status === "delivered") status = "Delivered";
    if (item.status === "cancelled") status = "Not delivered";
    return {
      name: item.description || item.type || item.deliverable_id,
      agreed_period: start && end ? start + " to " + end : "",
      actual_period: publication && publication.published_at ? publication.published_at : "",
      evidence: references.join("; ") || (publication ? "Publication recorded" : ""),
      url: publication ? publication.url : "",
      status
    };
  });

  for (const item of register.deliverables || []) {
    for (const metric of item.metrics || []) {
      const key = METRIC_ALIASES[String(metric.name || "").trim().toLowerCase()];
      const mapped = {
        value: metric.value,
        source: metric.source_ref,
        period: metric.measured_at,
        limitation: ""
      };
      if (key) {
        if (metrics[key] && metrics[key].value !== undefined && metrics[key].value !== null) {
          additionalMetrics.push({label: metric.name, value: metric.value, source: metric.source_ref, period: metric.measured_at, limitation: "Additional recorded measurement; not combined with other records."});
        } else metrics[key] = mapped;
      } else {
        additionalMetrics.push({label: metric.name, value: metric.value, source: metric.source_ref, period: metric.measured_at, limitation: ""});
      }
    }
  }

  const category = register.advertiser && register.advertiser.category ? register.advertiser.category.replace(/_/g, " ") : "";
  return {
    campaign: {
      advertiser: register.advertiser.organisation,
      reference: register.commercial_reference || register.campaign_id,
      package: "",
      agreed_period: start && end ? start + " to " + end : "",
      actual_period: "",
      reporting_period: start && end ? start + " to " + end : "",
      prepared_on: register.record_updated_at || "",
      ironteal_contact: ""
    },
    deliverables,
    metrics,
    additional_metrics: additionalMetrics,
    delivery_notes: {
      delivered: deliverables.filter((d) => d.status === "Delivered").map((d) => d.name).join("; "),
      changes: "",
      corrections: "",
      outstanding: deliverables.filter((d) => d.status === "Pending").map((d) => d.name).join("; ")
    },
    evidence_links: evidenceLinks,
    _register: {campaign_id: register.campaign_id, category}
  };
}

function validate(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) fail("Input must be a JSON object.");
  if (typeof data.campaign_id === "string" && data.advertiser && data.campaign_period && Array.isArray(data.deliverables)) {
    data = fromEvidenceRegister(data);
  }
  const campaign = data.campaign || {};
  const advertiser = clean(campaign.advertiser, "campaign.advertiser", true);
  const reference = clean(campaign.reference, "campaign.reference");
  const packageName = clean(campaign.package, "campaign.package");
  const agreedPeriod = clean(campaign.agreed_period, "campaign.agreed_period");
  const actualPeriod = clean(campaign.actual_period, "campaign.actual_period");
  const reportingPeriod = clean(campaign.reporting_period, "campaign.reporting_period");
  const preparedOn = clean(campaign.prepared_on, "campaign.prepared_on");
  const contact = clean(campaign.ironteal_contact, "campaign.ironteal_contact");

  const deliveries = Array.isArray(data.deliverables) ? data.deliverables : [];
  const safeDeliveries = deliveries.map((item, index) => {
    const status = clean(item.status, "deliverables[" + index + "].status", true);
    if (!["Delivered", "Pending", "Not delivered"].includes(status)) fail("Deliverable status must be Delivered, Pending, or Not delivered.");
    if (status === "Delivered" && !clean(item.evidence, "deliverables[" + index + "].evidence", true) && !item.url) fail("Delivered items need an evidence reference.");
    return {
      name: clean(item.name, "deliverable.name", true),
      agreed: clean(item.agreed_period, "deliverable.agreed_period"),
      actual: clean(item.actual_period, "deliverable.actual_period"),
      evidence: clean(item.evidence, "deliverable.evidence"),
      url: safeUrl(item.url, "deliverable.url"),
      status
    };
  });

  const metrics = data.metrics || {};
  const safeMetrics = METRICS.map(([key, label]) => {
    const metric = metrics[key] || {};
    const source = clean(metric.source, "metrics." + key + ".source");
    const period = clean(metric.period, "metrics." + key + ".period");
    const limitation = clean(metric.limitation, "metrics." + key + ".limitation");
    const value = metricValue(metric, label);
    if (value !== "Not measured for this campaign" && !source) fail(label + " requires a named source when a value is reported.");
    return {label, value, source: source || "—", period: period || "—", limitation: limitation || "—"};
  });

  const additionalMetrics = (Array.isArray(data.additional_metrics) ? data.additional_metrics : []).map((metric, index) => {
    const value = metricValue(metric, "additional_metrics[" + index + "]");
    const source = clean(metric.source, "additional_metrics.source");
    if (value !== "Not measured for this campaign" && !source) fail("Additional reported metrics require a named source.");
    return {
      label: clean(metric.label, "additional_metrics.label", true),
      value,
      source: source || "—",
      period: clean(metric.period, "additional_metrics.period") || "—",
      limitation: clean(metric.limitation, "additional_metrics.limitation") || "—"
    };
  });

  const notes = data.delivery_notes || {};
  const evidenceLinks = Array.isArray(data.evidence_links) ? data.evidence_links.map((item, index) => ({
    label: clean(item.label, "evidence_links[" + index + "].label", true),
    url: safeUrl(item.url, "evidence_links[" + index + "].url", true)
  })) : [];

  return {
    campaign: {advertiser, reference, packageName, agreedPeriod, actualPeriod, reportingPeriod, preparedOn, contact},
    deliveries: safeDeliveries,
    metrics: safeMetrics.concat(additionalMetrics),
    notes: {
      delivered: clean(notes.delivered, "delivery_notes.delivered"),
      changes: clean(notes.changes, "delivery_notes.changes"),
      corrections: clean(notes.corrections, "delivery_notes.corrections"),
      outstanding: clean(notes.outstanding, "delivery_notes.outstanding")
    },
    evidenceLinks
  };
}

function render(d) {
  const c = d.campaign;
  const lines = [
    "# Advertiser campaign completion report", "",
    "**Advertiser:** " + c.advertiser,
    "**Campaign reference:** " + (c.reference || "Not supplied"),
    "**Package:** " + (c.packageName || "Not supplied"),
    "**Agreed period:** " + (c.agreedPeriod || "Not supplied"),
    "**Actual delivery period:** " + (c.actualPeriod || "Not supplied"),
    "**Reporting period:** " + (c.reportingPeriod || "Not supplied"),
    "**Prepared on:** " + (c.preparedOn || "Not supplied"),
    "**IronTeal contact:** " + (c.contact || "Not supplied"),
    "", "## Deliverables", "",
    "| Deliverable | Agreed period | Actual period | Evidence | Status |",
    "|---|---|---|---|---|"
  ];
  if (!d.deliveries.length) lines.push("| No deliverables supplied | — | — | — | Pending |");
  d.deliveries.forEach(item => {
    const evidence = item.url ? "[" + cell(item.evidence || "Open evidence") + "](" + item.url + ")" : cell(item.evidence || "—");
    lines.push("| " + [item.name, item.agreed, item.actual, evidence, item.status].map(cell).join(" | ") + " |");
  });
  lines.push("", "## Verified performance", "", "| Metric | Result | Source | Period / definition | Limitation |", "|---|---:|---|---|---|");
  d.metrics.forEach(item => lines.push("| " + [item.label, item.value, item.source, item.period, item.limitation].map(cell).join(" | ") + " |"));
  lines.push("", "## Delivery notes", "");
  lines.push("- Delivered: " + (d.notes.delivered || "Not supplied"));
  lines.push("- Changes or interruptions: " + (d.notes.changes || "None reported"));
  lines.push("- Corrections or make-goods: " + (d.notes.corrections || "None reported"));
  lines.push("- Outstanding items: " + (d.notes.outstanding || "None reported"));
  if (d.evidenceLinks.length) {
    lines.push("", "## Supporting evidence", "");
    d.evidenceLinks.forEach(item => lines.push("- [" + item.label.replace(/\]/g, "\\]") + "](" + item.url + ")"));
  }
  lines.push("", "---", "", "Figures are limited to the evidence and sources listed above. “Not measured for this campaign” means no verified figure was supplied; no estimates or audience projections have been substituted.", "");
  return lines.join("\n");
}

function main(argv) {
  if (argv.length !== 2) {
    process.stderr.write("Usage: node scripts/generate-advertiser-report.js <evidence-register-or-report-input.json> <output.md>\n");
    process.exitCode = 2;
    return;
  }
  const inputPath = path.resolve(argv[0]);
  const outputPath = path.resolve(argv[1]);
  if (inputPath === outputPath) fail("Input and output paths must be different.");
  const data = validate(JSON.parse(fs.readFileSync(inputPath, "utf8")));
  fs.mkdirSync(path.dirname(outputPath), {recursive: true});
  fs.writeFileSync(outputPath, render(data), {flag: "wx"});
  process.stdout.write("Report created: " + outputPath + "\n");
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    process.stderr.write("Report not created: " + error.message + "\n");
    process.exitCode = 1;
  }
}

module.exports = {validate, render, fromEvidenceRegister};
