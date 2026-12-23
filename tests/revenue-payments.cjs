const fs = require("node:fs");
const assert = require("node:assert/strict");

const advertise = fs.readFileSync("advertise.html", "utf8");
const revenue = fs.readFileSync("revenue.html", "utf8");
const payments = fs.readFileSync("revenue-payments.js", "utf8");
const migration = fs.readFileSync("supabase/migration-38-advertiser-payment-verification.sql", "utf8");

assert.match(advertise, /id: orderId/);
assert.match(advertise, /payment-submit-form/);
assert.match(advertise, /from\("ad_payment_submissions"\)\.insert/);
assert.match(advertise, /currentOrderId = orderId/);
assert.match(revenue, /id="payment-review"/);
assert.match(revenue, /revenue-payments\.js/);
assert.match(payments, /\.eq\("status", "pending"\)/);
assert.match(payments, /status: choice\[0\]/);
assert.match(migration, /enable row level security/i);
assert.match(migration, /to anon, authenticated/i);
assert.match(migration, /ad payments: admin reads/i);
assert.match(migration, /ad_payment_verified_sync_order/i);
assert.match(migration, /lower\(trim\(transaction_reference\)\)/i);
assert.doesNotMatch(payments, /service_role|SUPABASE_SERVICE_KEY/i);

console.log("Revenue payment workflow checks passed.");
