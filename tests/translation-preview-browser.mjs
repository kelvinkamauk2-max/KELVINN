import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = (process.env.SITE_URL || "").replace(/\/$/, "");
const endpoint = "https://ironteal-translation.kelvinkamauk2.workers.dev/";
assert.ok(base, "SITE_URL must point to the Cloudflare branch preview");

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
  const response = await responsePromise;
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

  // A deterministic aborted request verifies graceful English fallback.
  await selector.selectOption("en");
  assert.equal((await page.locator("#lead-story h3").innerText()).trim(), original,
    "Selecting English must restore the original homepage text");
  await page.route(endpoint, route => route.abort());
  await selector.selectOption("fr");
  await page.waitForFunction(() => {
    const status = document.querySelector("#it-translation-status");
    return status && status.textContent.includes("The original English page is unchanged");
  }, null, { timeout: 15000 });
  assert.equal((await page.locator("#lead-story h3").innerText()).trim(), original,
    "A failed Worker request must not replace the original English heading");
  assert.equal(await page.locator(".it-translation-retry").isVisible(), true,
    "A temporary failure must offer a manual retry");

  console.log("Live preview-origin Worker request, translation rendering, English restoration and network-failure fallback passed.");
} finally {
  await browser.close();
}
