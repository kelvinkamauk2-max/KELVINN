import { chromium } from "playwright";
import assert from "node:assert/strict";

const configuredBase = new URL(process.env.SITE_URL || "http://127.0.0.1:8765");
// Exercise the same preview-only campaign path as a Cloudflare Pages PR preview.
// Resolve a synthetic *.pages.dev hostname to the local read-only test server.
const previewHost = "ironteal-pr-preview.pages.dev";
configuredBase.hostname = previewHost;
const base = configuredBase.toString().replace(/\/$/, "");
const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist", "--host-resolver-rules=MAP " + previewHost + " 127.0.0.1"]
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const now = new Date().toISOString();
  await page.route("**/news.json*", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      updated: now,
      items: [
        {
          headline: "Nairobi launches a new public transport corridor",
          link: "https://example.com/nairobi-transport",
          outlet: "Example World Desk",
          category: "World",
          date: now.slice(0, 10),
          time: now,
          summary: "A new transport corridor is being introduced across Nairobi, Kenya."
        },
        {
          headline: "Gaza communities report new humanitarian needs",
          link: "https://example.com/gaza-report",
          outlet: "Example Global News",
          category: "World",
          date: now.slice(0, 10),
          time: now,
          summary: "Local organisations in Gaza are assessing changing humanitarian needs."
        }
      ]
    })
  }));
  await page.goto(base + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
  const globalView = page.locator('.home-globe-stage[href="living-globe.html"]');
  await globalView.waitFor({ state: "attached", timeout: 10000 });
  await globalView.evaluate(element => element.click());
  await page.waitForURL(url => /\/living-globe(?:\.html)?\/?$/.test(url.pathname), { timeout: 10000 });
  await page.getByText("Newsroom connected", { exact: true }).waitFor({ timeout: 30000 });
  const ticker = page.locator("#ticker-story");
  await ticker.waitFor({ timeout: 5000 });
  assert.match(await ticker.textContent() || "", /Nairobi|Gaza/, "The live ticker must use real feed headlines");
  const markers = page.locator(".marker-button");
  await markers.first().waitFor({ timeout: 30000 });
  assert.equal(await markers.count(), 3, "Two newsroom locations and the separate Founder Spotlight should be mapped");
  assert.equal(await page.locator('.marker-button[data-founder-spotlight]').count(), 1, "The Founder Spotlight must have its own distinct marker");
  assert.equal(await page.locator("#founder-marker-legend").isVisible(), true, "The Founder Spotlight legend must be visible during the campaign");
  assert.equal(await page.locator("#founder-birthday-spotlight").isVisible(), true, "The Founder Spotlight card must be visible during the campaign");
  await page.locator("#spin-toggle").click();
  assert.equal(await page.locator("#spin-toggle").getAttribute("aria-pressed"), "true", "Pause the rotating globe so marker hit-testing is deterministic");
  const storyMarker = page.locator('.marker-button[data-location-key]').first();
  await storyMarker.evaluate((marker) => marker.click());
  await page.waitForFunction(() => {
    const heading = document.querySelector("#story-detail h2");
    return !!heading && /Nairobi|Gaza/.test(heading.textContent || "");
  }, null, { timeout: 5000 });
  assert.equal(await storyMarker.getAttribute("aria-pressed"), "true", "The selected globe marker must visibly remain active");
  const heading = await page.locator("#story-detail h2").textContent();
  assert.match(heading || "", /Nairobi|Gaza/, "Selecting a map marker must open its matching story");
  const source = page.locator("#story-detail a.source-link");
  assert.equal(await source.count(), 1, "Story details must expose the original publisher link");
  assert.match(await source.getAttribute("href") || "", /^https:\/\/example\.com\//);
  const headline = page.locator(".story-item").filter({ hasText: "Nairobi launches a new public transport corridor" });
  await headline.click();
  assert.match((await page.locator("#story-detail h2").textContent()) || "", /Nairobi launches/);
  await storyMarker.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => {
    const heading = document.querySelector("#story-detail h2");
    return !!heading && /Nairobi|Gaza/.test(heading.textContent || "");
  }, null, { timeout: 5000 });
  assert.match((await page.locator("#story-detail h2").textContent()) || "", /Nairobi|Gaza/, "Keyboard activation must open marker story details");
  const founderMarker = page.locator('.marker-button[data-founder-spotlight]');
  const founderHit = await founderMarker.evaluate(el => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { rect: { x: r.x, y: r.y, width: r.width, height: r.height }, hitTag: hit?.tagName || null, hitClass: hit?.className?.baseVal || hit?.className || null, hitIsMarker: hit === el || el.contains(hit) }; });
  console.log("Founder marker hit-test:", JSON.stringify(founderHit));
  assert.equal(founderHit.hitIsMarker, true, "The Founder Spotlight marker must be the actual topmost clickable target, not obscured by the Nairobi newsroom marker");
  await founderMarker.click();
  await page.locator("#story-detail h2").filter({ hasText: "THE FOUNDER’S STORY" }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator("#story-detail a.source-link").getAttribute("href"), "story.html?id=8f31bb0b-510f-4397-a33e-fd342d488167", "The Founder Spotlight detail must open the existing published story reader");
  await page.waitForFunction(() => document.querySelector('.marker-button[data-founder-spotlight]')?.getAttribute("aria-pressed") === "true", null, { timeout: 5000 });
  assert.equal(await page.locator('.marker-button[data-founder-spotlight]').getAttribute("aria-pressed"), "true", "The Founder Spotlight marker must expose its active state");
  await page.setViewportSize({ width: 390, height: 844 });
  const widths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  assert.ok(widths.document <= widths.viewport + 1, "The globe must not cause horizontal overflow on mobile");
  console.log("Living Globe browser marker and story-selection checks passed.");
} finally {
  await browser.close();
}
