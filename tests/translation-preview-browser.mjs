import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = (process.env.SITE_URL || "").replace(/\/$/, "");
const endpoint = "https://ironteal-translation.kelvinkamauk2.workers.dev/";
assert.ok(base, "SITE_URL must point to the Cloudflare branch preview");

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  // Restrict this live integration probe to one real homepage heading so the
  // deployed Worker receives exactly one new segment, not the whole page.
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

  await selector.selectOption("sw");
  const request = await requestPromise;
  const response = await responsePromise;
  assert.equal(new URL(request.url()).origin, new URL(endpoint).origin);
  const payload = request.postDataJSON();
  assert.equal(payload.targetLang, "sw");
  assert.equal(payload.segments.length, 1, "Preview smoke test must consume only one new translation segment");
  assert.equal(payload.segments[0].text.trim(), original);
  assert.equal(response.status(), 200, "The deployed Worker must accept the real preview-origin request");
  const result = await response.json();
  assert.equal(result.targetLang, "sw");
  assert.equal(result.translations.length, 1);
  assert.ok(result.translations[0].text && result.translations[0].text !== original,
    "The deployed Worker must return a translated homepage heading");
  await page.waitForFunction(() => {
    const status = document.querySelector("#it-translation-status");
    return status && status.textContent.includes("Translated 1 text sections");
  }, null, { timeout: 10000 });
  const translated = (await page.locator("#lead-story h3").innerText()).trim();
  assert.notEqual(translated, original, "The homepage heading must visibly update from the Worker response");
  await selector.selectOption("en");
  assert.equal((await page.locator("#lead-story h3").innerText()).trim(), original,
    "Selecting English must restore the original homepage text");
  console.log("Live branch-preview language selector called the deployed Worker and restored English.");
} finally {
  await browser.close();
}
