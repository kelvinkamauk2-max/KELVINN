import { chromium } from "playwright";
import assert from "node:assert/strict";

const base = (process.env.SITE_URL || "http://127.0.0.1:8765").replace(/\/$/, "");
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
  await page.goto(base + "/living-globe.html", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.getByText("Newsroom connected", { exact: true }).waitFor({ timeout: 30000 });
  const ticker = page.locator("#ticker-story");
  await ticker.waitFor({ timeout: 5000 });
  assert.match(await ticker.textContent() || "", /Nairobi|Gaza/, "The live ticker must use real feed headlines");
  const markers = page.locator(".marker-button");
  await markers.first().waitFor({ timeout: 30000 });
  assert.equal(await markers.count(), 2, "Both distinct story locations should be mapped");
  await markers.first().click({ force: true });
  await page.locator("#story-detail h2").waitFor({ timeout: 5000 });
  assert.equal(await markers.first().getAttribute("aria-pressed"), "true", "The selected globe marker must visibly remain active");
  const heading = await page.locator("#story-detail h2").textContent();
  assert.match(heading || "", /Nairobi|Gaza/, "Selecting a map marker must open its matching story");
  const source = page.locator("#story-detail a.source-link");
  assert.equal(await source.count(), 1, "Story details must expose the original publisher link");
  assert.match(await source.getAttribute("href") || "", /^https:\/\/example\.com\//);
  const headline = page.locator(".story-item").filter({ hasText: "Nairobi launches a new public transport corridor" });
  await headline.click();
  assert.match((await page.locator("#story-detail h2").textContent()) || "", /Nairobi launches/);
  await markers.last().focus();
  await page.keyboard.press("Enter");
  assert.match((await page.locator("#story-detail h2").textContent()) || "", /Nairobi|Gaza/, "Keyboard activation must open marker story details");
  await page.setViewportSize({ width: 390, height: 844 });
  const widths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  assert.ok(widths.document <= widths.viewport + 1, "The globe must not cause horizontal overflow on mobile");

  await page.goto(base + "/index.html?preview=1", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.locator("#founder-birthday-home").waitFor({ state: "visible", timeout: 10000 });
  assert.match((await page.locator("#founder-birthday-home").textContent()) || "", /THE FOUNDER’S STORY[\s\S]*STILL STANDING\. STILL BUILDING\./);
  assert.match(await page.locator("#founder-birthday-home a").getAttribute("href") || "", /founder-birthday\.html\?preview=1/);

  await page.goto(base + "/living-globe.html?preview=1", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.getByText("Newsroom connected", { exact: true }).waitFor({ timeout: 30000 });
  await page.locator(".founder-marker-button").waitFor({ timeout: 10000 });
  assert.equal(await page.locator(".marker-button").count(), 3, "Preview mode must add a separate founder marker without changing story-location counts");
  await page.locator(".founder-marker-button").focus();
  await page.keyboard.press("Enter");
  assert.match((await page.locator("#story-detail h2").textContent()) || "", /FOUNDER’S STORY/);
  assert.match((await page.locator("#story-detail").textContent()) || "", /NOT A NEWS INCIDENT/);
  assert.match(await page.locator("#story-detail a.source-link").getAttribute("href") || "", /founder-birthday\.html/);

  await page.goto(base + "/founder-birthday.html?preview=1", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.locator("#founder-feature").waitFor({ state: "visible", timeout: 10000 });
  await page.locator(".fb-portrait-pending").waitFor({ timeout: 10000 });
  assert.match((await page.locator(".fb-hero").textContent()) || "", /THE FOUNDER’S STORY[\s\S]*STILL STANDING\. STILL BUILDING\./);
  assert.match((await page.locator(".fb-copy").textContent()) || "", /The Rastaman is still standing/i);
  assert.doesNotMatch((await page.locator(".fb-hero").textContent()) || "", /HAPPY BIRTHDAY, KELVIN KAMAU/);
  await page.setViewportSize({ width: 390, height: 844 });
  const featureWidths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: window.innerWidth }));
  assert.ok(featureWidths.document <= featureWidths.viewport + 1, "The birthday feature must not cause horizontal overflow on mobile");
  console.log("Living Globe and Founder’s Birthday Special browser checks passed.");
} finally {
  await browser.close();
}
