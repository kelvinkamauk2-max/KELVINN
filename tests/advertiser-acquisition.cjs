const fs = require("node:fs");
const assert = require("node:assert/strict");

const revenue = fs.readFileSync("revenue.html", "utf8");
const advertise = fs.readFileSync("advertise.html", "utf8");
const mediaKit = fs.readFileSync("media-kit.html", "utf8");
const app = fs.readFileSync("advertiser-acquisition.js", "utf8");
const migration = fs.readFileSync("supabase/migration-45-advertiser-acquisition.sql", "utf8");

assert.match(revenue, /id="advertiser-acquisition"/);
assert.match(revenue, /id="aa-prospect-form"/);
assert.match(revenue, /advertiser-acquisition\.js/);
assert.match(advertise, /href="media-kit\.html"/);
assert.match(mediaKit, /Audience transparency/);
assert.match(mediaKit, /do not claim a large readership/i);
assert.match(mediaKit, /No reach or conversion outcome is guaranteed/i);
assert.match(mediaKit, /Technology & fintech/);
assert.match(mediaKit, /Business & professional services/);
assert.match(mediaKit, /Tourism, education & lifestyle/);
assert.match(app, /from\("advertiser_prospects"\)/);
assert.match(app, /from\("advertiser_outreach"\)/);
assert.match(app, /converted_order_id/);
assert.match(app, /paid, live or completed booking/);
assert.match(app, /aa-progress-total/);
assert.match(app, /aa-revenue-month/);
assert.doesNotMatch(app, /\.from\(["']ad_orders["']\)\.insert/);
assert.doesNotMatch(app, /fetch\(|XMLHttpRequest|sendBeacon/);
assert.doesNotMatch(app, /innerHTML\s*=/);

assert.match(migration, /create table if not exists public\.advertiser_prospects/i);
assert.match(migration, /create table if not exists public\.advertiser_outreach/i);
assert.match(migration, /alter table public\.advertiser_prospects enable row level security/i);
assert.match(migration, /alter table public\.advertiser_outreach enable row level security/i);
assert.match(migration, /p\.role = 'admin'/i);
assert.match(migration, /revoke all on public\.advertiser_prospects from anon/i);
assert.match(migration, /revoke all on public\.advertiser_outreach from anon/i);
assert.match(migration, /references public\.ad_orders/i);
assert.doesNotMatch(migration, /grant .* to anon/i);

console.log("Advertiser acquisition, transparency and RLS checks passed.");
