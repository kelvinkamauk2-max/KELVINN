"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const html = fs.readFileSync("commercial/prototypes/campaign-operations-dashboard/index.html", "utf8");
const script = html.match(/<script id="prototype-code">([\s\S]*?)<\/script>/);
assert.ok(script, "inline prototype logic exists");
const context = { module: { exports: {} }, console };
vm.runInNewContext(script[1], context);
const core = context.module.exports;
const campaign = {
  id: "DEMO-2026-001", advertiser: "Fictional Sponsor",
  period: { start: "2026-12-28", end: "2027-01-10" },
  booking: { confirmed: true },
  approvals: { commercial: { verified: true } },
  deliverables: [{ id: "D1", type: "sponsored_story", description: "Demo story", status: "awaiting_approval", approvals: {}, delivery_evidence: [], metrics: [] }]
};
const item = campaign.deliverables[0];
assert.equal(core.canStart(campaign, item), false);
assert.throws(() => core.startProduction(campaign, item), /Production blocked/);
core.approve(item, "advertiser", "DEMO-ADVERTISER-APPROVAL", "2026-12-27");
assert.equal(core.canStart(campaign, item), false, "Advertiser approval cannot bypass editorial approval");
core.approve(item, "editorial", "DEMO-EDITORIAL-APPROVAL", "2026-12-27");
assert.equal(core.canStart(campaign, item), true);
core.startProduction(campaign, item);
assert.throws(() => core.deliver(item, { url: "http://example.com", evidence_ref: "DEMO-PROOF" }), /HTTPS/);
core.deliver(item, { url: "https://example.com/demo", evidence_ref: "DEMO-PROOF" });
assert.equal(item.status, "delivered");
assert.throws(() => core.addMetric(item, { name: "Views", value: -2, source_ref: "DEMO", measured_at: "2026-12-27" }), /non-negative/);
assert.throws(() => core.addMetric(item, { name: "Views", value: 2, source_ref: "", measured_at: "2026-12-27" }), /required/);
core.addMetric(item, { name: "Page views", value: 2, source_ref: "DEMO-ANALYTICS", measured_at: "2026-12-27" });
const result = core.report(campaign);
assert.equal(result.complete, true);
assert.match(result.markdown, /DEMO-PROOF/);
assert.match(result.markdown, /Page views: 2/);
assert.equal(core.stage(campaign), "report_review");
const display = { type: "display_placement", status: "in_production" };
assert.throws(() => core.deliver(display, { url: "https://example.com/ad", evidence_ref: "DEMO-END" }), /seven-day/);
core.deliver(display, { url: "https://example.com/ad", evidence_ref: "DEMO-END", window_complete: true });
const unconfirmed = { booking: { confirmed: false }, deliverables: [] };
assert.throws(() => core.report(unconfirmed), /confirmed bookings/);
assert.doesNotMatch(html, /fetch\s*\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|supabase-js/i);
assert.doesNotMatch(html, /https:\/\/(?!example\.com)/i, "No external dependency URLs should be embedded");
console.log("Campaign dashboard prototype tests passed.");
