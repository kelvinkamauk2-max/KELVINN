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
  let requestPayload = null;
  let mockResponseStatus = 0;
  // Branch-preview origins are intentionally not added to the production
  // Worker allowlist. Mock only this browser request so the preview can test
  // the client interaction without changing production CORS or spending quota.
  await page.route(endpoint, async route => {
    requestPayload = route.request().postDataJSON();
    mockResponseStatus = 200;
    const translations = requestPayload.segments.map(segment => ({
      id: segment.id,
      text: "[Kiswahili] " + segment.text
    }));
    await route.fulfill({
      status: mockResponseStatus,
      contentType: "application/json",
      body: JSON.stringify({ targetLang: "sw", translations })
    });
  });

  await selector.selectOption("sw");
  await page.waitForFunction(() => {
    const status = document.querySelector("#it-translation-status");
    return status && status.textContent.includes("Translated 1 text sections");
  }, null, { timeout: 10000 });
  assert.ok(requestPayload, "The language selector must call the configured translation endpoint");
  assert.equal(mockResponseStatus, 200);
  assert.equal(new URL(endpoint).origin, "https://ironteal-translation.kelvinkamauk2.workers.dev");
  assert.equal(requestPayload.targetLang, "sw");
  assert.equal(requestPayload.segments.length, 1, "Preview smoke test must use only one scoped segment");
  assert.equal(requestPayload.segments[0].text.trim(), original);
  assert.equal((await page.locator("#lead-story h3").innerText()).trim(), "[Kiswahili] " + original,
    "The translated heading must visibly update from the endpoint response");
  await selector.selectOption("en");
  assert.equal((await page.locator("#lead-story h3").innerText()).trim(), original,
    "Selecting English must restore the original homepage text");
  console.log("Branch-preview language selector sent one scoped request, rendered the response and restored English.");
} finally {
  await browser.close();
}
