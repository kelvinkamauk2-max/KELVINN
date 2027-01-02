import { chromium } from "playwright";
import assert from "node:assert/strict";

const configuredBase = new URL(process.env.SITE_URL || "http://127.0.0.1:8765");
const base = configuredBase.toString().replace(/\/$/, "");
const browser = await chromium.launch({
  headless: true,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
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
  assert.equal(await markers.count(), 2, "Only newsroom story locations should be mapped after the birthday campaign");
  assert.equal(await page.locator('.marker-button[data-founder-spotlight]').count(), 0, "The expired birthday campaign must not appear as a newsroom marker");
  assert.equal(await page.locator("#founder-birthday-spotlight").count(), 0, "The expired birthday spotlight card must be removed");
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
  await page.setViewportSize({ width: 390, height: 844 });
  const widths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  assert.ok(widths.document <= widths.viewport + 1, "The globe must not cause horizontal overflow on mobile");
  console.log("Living Globe browser marker and story-selection checks passed.");
} finally {
  await browser.close();
}
