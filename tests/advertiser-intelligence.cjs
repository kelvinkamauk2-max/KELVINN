const fs = require("node:fs");
const assert = require("node:assert/strict");

const moduleSource = fs.readFileSync("advertiser-intelligence.js", "utf8");
const loader = fs.readFileSync("outreach-studio.js", "utf8");
const migration = fs.readFileSync("supabase/migration-46-advertiser-prospect-intelligence.sql", "utf8");

for (const field of [
  "research_status", "evidence_url", "contact_role", "fit_rationale",
  "audience_alignment_score", "sponsorship_fit_score", "budget_signal_score",
  "decision_maker_access_score", "research_verified_at", "recommended_next_action"
]) {
  assert.ok(migration.includes(field), "Migration must add " + field);
  assert.ok(moduleSource.includes(field), "UI must read/write " + field);
}

assert.match(migration, /alter table public\.advertiser_prospects/i);
assert.match(migration, /check \(audience_alignment_score between 0 and 5\)/i);
assert.match(migration, /check \(sponsorship_fit_score between 0 and 5\)/i);
assert.match(migration, /check \(budget_signal_score between 0 and 5\)/i);
assert.match(migration, /check \(decision_maker_access_score between 0 and 5\)/i);
assert.match(migration, /research_status in \('unresearched','researching','verified','needs_review'\)/i);

assert.match(moduleSource, /RMS\.session\(\)/);
assert.match(moduleSource, /from\("advertiser_prospects"\)/);
assert.match(moduleSource, /scoreValue/);
assert.match(moduleSource, /No prospect stage or outreach record was changed/);
assert.match(moduleSource, /Verified research needs a public evidence URL/);
assert.match(moduleSource, /advertiser-acquisition/);
assert.match(loader, /advertiser-intelligence\.js/);

assert.doesNotMatch(moduleSource, /\.insert\s*\(/);
assert.doesNotMatch(moduleSource, /\.delete\s*\(/);
assert.doesNotMatch(moduleSource, /\.upsert\s*\(/);
assert.doesNotMatch(moduleSource, /fetch\(|XMLHttpRequest|sendBeacon/);
assert.doesNotMatch(moduleSource, /innerHTML\s*=/);

console.log("Advertiser prospect intelligence, evidence and write-boundary checks passed.");
