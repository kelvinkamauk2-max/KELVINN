import assert from "node:assert/strict";
import worker from "../workers/translation/src/index.mjs";

async function preflight(origin) {
  return worker.fetch(new Request("https://translation-worker.test/", {
    method: "OPTIONS",
    headers: { Origin: origin }
  }), {
    // Simulate an already-deployed environment variable that lists only
    // production, while a new Pages branch preview is being tested.
    ALLOWED_ORIGINS: "https://ironteal.pages.dev"
  });
}

for (const origin of [
  "https://ironteal.pages.dev",
  "https://feat-homepage-trust-transpar.ironteal.pages.dev",
  "https://pr-285.ironteal.pages.dev"
]) {
  const response = await preflight(origin);
  assert.equal(response.status, 200, origin + " should pass the translation preflight");
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
}

for (const origin of [
  "http://feat-homepage-trust-transpar.ironteal.pages.dev",
  "https://ironteal.pages.dev.attacker.example",
  "https://unrelated.example"
]) {
  const response = await preflight(origin);
  assert.equal(response.status, 403, origin + " must remain blocked");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
}

console.log("Translation Worker origin allowlist tests passed.");
