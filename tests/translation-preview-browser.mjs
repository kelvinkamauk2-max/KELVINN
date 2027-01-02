import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = (process.env.SITE_URL || "").replace(/\/$/, "");
const endpoint = "https://ironteal-translation.kelvinkamauk2.workers.dev/";
assert.ok(base, "SITE_URL must point to the Cloudflare branch preview");

const previewOrigin = new URL(base).origin;
const preflight = await fetch(endpoint, {
  method: "OPTIONS",
  headers: {
    Origin: previewOrigin,
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "content-type"
  }
});
const allowedOrigin = preflight.headers.get("access-control-allow-origin");
console.log("Translation Worker preflight:", JSON.stringify({
  origin: previewOrigin,
  status: preflight.status,
  allowOrigin: allowedOrigin,
  allowMethods: preflight.headers.get("access-control-allow-methods"),
  allowHeaders: preflight.headers.get("access-control-allow-headers")
}));
assert.equal(preflight.status, 200, "Translation Worker must accept the branch-preview CORS preflight");
assert.equal(allowedOrigin, previewOrigin, "Translation Worker must echo the exact branch-preview origin");

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  // Restrict the live request to one homepage heading to keep quota use bounded.
  await page.addInitScript(() => {
    window.IT_TRANSLATION_TEST_SCOPE = "#lead-story h3";
  });
  await page.goto(base + "/?translation-smoke=" + Date.now(), {
    waitUntil: "domcontentloaded",
    timeout: 45000
  });
  const selector = page.locator("#it-language");
  await selector.waitFor({ state: "visible", timeout: 20000 });
  await page.waitForFunction(() => window.IT_TRANSLATION_READY === true, null, { timeout: 20000 });
  await page.waitForFunction(() => {
    const heading = document.querySelector("#lead-story h3");
    return !!heading && !!heading.textContent.trim();
  }, null, { timeout: 30000 });

  const original = (await page.locator("#lead-story h3").innerText()).trim();
  const requestPromise = page.waitForRequest(request =>
    request.url() === endpoint && request.method() === "POST", { timeout: 30000 });
  const responsePromise = page.waitForResponse(response =>
    response.url() === endpoint && response.request().method() === "POST", { timeout: 90000 });

  // Real browser request: a failed OPTIONS preflight or disallowed preview
  // origin will make this test fail rather than being hidden by a mock.
  await selector.selectOption("sw");
  const request = await requestPromise;
  const failedPost = page.waitForEvent("requestfailed", {
    predicate: failed => failed.url() === endpoint && failed.method() === "POST",
    timeout: 90000
  }).then(failed => {
    throw new Error("Translation POST failed before a response: " + (failed.failure()?.errorText || "unknown network failure"));
  });
  const response = await Promise.race([responsePromise, failedPost]);
  const payload = request.postDataJSON();
  assert.equal(payload.targetLang, "sw");
  assert.equal(payload.segments.length, 1, "Preview smoke test must use only one scoped segment");
  assert.equal(payload.segments[0].text.trim(), original);
  assert.equal(response.status(), 200, "The deployed Worker must accept the actual preview origin");
  const result = await response.json();
  assert.equal(result.targetLang, "sw");
  assert.equal(result.translations.length, 1);
  assert.ok(result.translations[0].text && result.translations[0].text !== original,
    "The deployed Worker must return a real translated homepage heading");
  await page.waitForFunction(() => {
    const status = document.querySelector("#it-translation-status");
    return status && status.textContent.includes("Translated 1 text sections");
  }, null, { timeout: 10000 });
  const translated = (await page.locator("#lead-story h3").innerText()).trim();
  assert.notEqual(translated, original, "The homepage heading must visibly update from the Worker response");

  // Selecting English must restore the exact source text before the failure/retry test.
  await selector.selectOption("en");
  assert.equal((await page.locator("#lead-story h3").innerText()).trim(), original,
    "Selecting English must restore the original homepage text");

  // Fail the first French request deterministically, then remove the fault and
  // click the actual Retry control. The retry must issue a second live Worker POST.
  let frenchAttempts = 0;
  await page.route(endpoint, async route => {
    const request = route.request();
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      if (body && body.targetLang === "fr") {
        frenchAttempts++;
        if (frenchAttempts === 1) {
          await route.abort("failed");
          return;
        }
      }
    }
    await route.continue();
  });

  const firstFrenchRequest = page.waitForRequest(request =>
    request.url() === endpoint && request.method() === "POST" &&
    request.postDataJSON()?.targetLang === "fr", { timeout: 30000 });
  await selector.selectOption("fr");
  await firstFrenchRequest;
  await page.waitForFunction(() => {
    const status = document.querySelector("#it-translation-status");
    const retry = document.querySelector(".it-translation-retry");
    return status && status.textContent.includes("The original English page is unchanged") &&
      retry && !retry.hidden;
  }, null, { timeout: 15000 });
  assert.equal((await page.locator("#lead-story h3").innerText()).trim(), original,
    "A failed French request must leave the original English heading unchanged");
  assert.equal(await page.locator(".it-translation-retry").isVisible(), true,
    "A temporary French failure must expose the manual retry control");
  assert.equal(await selector.inputValue(), "en",
    "The language selector must return to English after the failed French request");

  const retryRequestPromise = page.waitForRequest(request =>
    request.url() === endpoint && request.method() === "POST" &&
    request.postDataJSON()?.targetLang === "fr", { timeout: 30000 });
  const retryResponsePromise = page.waitForResponse(response =>
    response.url() === endpoint && response.request().method() === "POST" &&
    response.request().postDataJSON()?.targetLang === "fr", { timeout: 90000 });

  await page.locator(".it-translation-retry").click();
  const retryRequest = await retryRequestPromise;
  const retryResponse = await retryResponsePromise;
  const retryPayload = retryRequest.postDataJSON();
  assert.equal(retryPayload.targetLang, "fr");
  assert.equal(retryPayload.segments.length, 1,
    "French retry must remain scoped to one homepage heading");
  assert.equal(retryPayload.segments[0].text.trim(), original,
    "French retry must send the original English source text");
  assert.equal(retryResponse.status(), 200,
    "The second French request must succeed against the live Worker");
  const retryResult = await retryResponse.json();
  assert.equal(retryResult.targetLang, "fr");
  assert.equal(retryResult.translations.length, 1);
  assert.ok(retryResult.translations[0].text &&
    retryResult.translations[0].text.trim() &&
    retryResult.translations[0].text.trim() !== original,
    "The live French retry must return translated text");

  await page.waitForFunction(() => {
    const status = document.querySelector("#it-translation-status");
    const retry = document.querySelector(".it-translation-retry");
    return status && status.textContent.includes("Translated 1 text sections") &&
      retry && retry.hidden;
  }, null, { timeout: 15000 });
  const frenchHeading = (await page.locator("#lead-story h3").innerText()).trim();
  assert.notEqual(frenchHeading, original,
    "A successful retry must visibly replace the English heading with French");
  assert.equal(await page.locator("html").getAttribute("lang"), "fr",
    "A successful retry must set the document language to French");
  assert.equal(await page.locator(".it-translation-retry").isVisible(), false,
    "The retry control must hide after successful translation");
  assert.equal(frenchAttempts, 2,
    "The test must observe exactly one failed French request and one retry request");

  console.log("Live Swahili translation, English restoration, French failure fallback, manual retry request and successful French rendering passed.");
} finally {
  await browser.close();
}
