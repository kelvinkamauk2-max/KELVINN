import { chromium } from "playwright";

const base = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/$/, "");
const browser = await chromium.launch({ headless: true });
const failures = [];
try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    page.on("pageerror", error => failures.push(error.message));
    const response = await page.goto(base + "/live-data.html#people", { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!response || !response.ok()) throw new Error("Live data page returned " + (response && response.status()));
    await page.locator("#people-count").waitFor({ state: "visible", timeout: 15000 });
    await page.waitForFunction(() => {
      const count = document.querySelector("#people-count");
      return count && count.textContent.trim() !== "Loading published profiles…";
    }, { timeout: 15000 });
    const count = (await page.locator("#people-count").innerText()).trim();
    if (count.toLowerCase() !== "1 published") throw new Error("Expected 1 published profile; displayed " + count);
    const card = page.locator("#people-feed .ld-story").filter({ hasText: "A New Year. A New Age. A Founder’s Story" });
    if (await card.count() !== 1) throw new Error("Published Founder profile was not rendered exactly once");
    const link = card.locator("h3 a");
    const href = await link.getAttribute("href");
    if (href !== "story.html?id=8f31bb0b-510f-4397-a33e-fd342d488167") throw new Error("Profile link points to wrong story: " + href);
    const image = card.locator("img").first();
    if (await image.count() !== 1) throw new Error("Published Founder profile cover image is missing");
    await image.evaluate(img => img.decode());
    const dimensions = await image.evaluate(img => ({ width: img.naturalWidth, height: img.naturalHeight }));
    if (!dimensions.width || !dimensions.height) throw new Error("Profile cover image did not load");
    console.log("PASS People & Personalities (" + viewport.width + "px): " + count + "; story link and cover image verified.");
    await page.close();
  }
} catch (error) {
  failures.push(String(error));
}
await browser.close();
if (failures.length) {
  failures.forEach(error => console.error("FAIL " + error));
  process.exit(1);
}
