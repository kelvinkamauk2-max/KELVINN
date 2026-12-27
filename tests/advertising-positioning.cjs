const fs = require("node:fs");
const assert = require("node:assert/strict");

const page = fs.readFileSync("advertise.html", "utf8");
assert.match(page, /building its reader community/i);
assert.match(page, /Audience figures and campaign outcomes are shared only when supported by verified data/i);
assert.match(page, /Introductory rates and transparent pilot terms/i);
assert.doesNotMatch(page, /global newsroom read by journalists, professionals/i);
assert.doesNotMatch(page, /Reach the IronTeal readership/i);
assert.match(page, /id="ad-form"/);
assert.match(page, /ad_orders/);
assert.match(page, /ad_payment_submissions/);
console.log("Advertising positioning and booking/payment flow preservation checks passed.");
