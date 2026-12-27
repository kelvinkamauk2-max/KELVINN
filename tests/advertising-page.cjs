"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const advertise = fs.readFileSync(path.join(root, "advertise.html"), "utf8");
const home = fs.readFileSync(path.join(root, "index.html"), "utf8");

assert.match(advertise, /<form id="payment-submit-form"/, "payment reference form must exist in the confirmation markup");
assert.match(advertise, /name="transaction_reference"[^>]*required/, "transaction reference must be required");
assert.match(advertise, /name="payment_method"/, "payment method selector must exist");
assert.match(advertise, /name="payer_phone"/, "optional payer phone field must exist");
assert.match(advertise, /id="payment-submit-status"/, "payment status region must exist");
assert.match(advertise, /var packageDefaults = \{ story: 5000, newsletter: 8000, display: 15000 \};/, "fallback prices must match the live site_settings values");
assert.match(advertise, /USD 50 per story/, "sponsored-story fallback price must be current");
assert.match(advertise, /USD 80 per edition/, "newsletter fallback price must be current");
assert.match(advertise, /USD 150 per week/, "display fallback price must be current");
assert.match(advertise, /paymentForm\.addEventListener\("submit"/, "payment reference handler must be wired");
assert.match(advertise, /status: "pending"/, "public payment submissions must remain pending for admin review");
assert.match(advertise, /Reference received\. It is pending verification/, "payment submission must not claim payment is verified");
assert.doesNotMatch(home, /Rates from USD 40|USD 60 per newsletter edition/, "homepage must not display stale fixed prices");
assert.match(home, /Current introductory rates are shown on the advertising page/, "homepage must direct readers to current rates");

console.log("Advertising page hostability and pricing checks passed.");
