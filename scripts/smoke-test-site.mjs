import { chromium } from "playwright";

const base = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/$/, "");
const expectedMarker = "og/newsroom-card.png";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  try {
    let response;
    let deployed = false;
    for (let attempt = 1; attempt <= 12; attempt += 1) {
      response = await page.goto(base + "/?smoke=" + Date.now(), { waitUntil: "domcontentloaded", timeout: 45000 });
      const html = await page.content();
      if (response?.ok() && html.includes(expectedMarker)) {
        deployed = true;
        break;
      }
      await sleep(15000);
    }
    if (!deployed) throw new Error("Cloudflare Pages did not serve the expected latest homepage code within the retry window.");

    await page.waitForFunction(() => {
      const links = document.querySelectorAll("#lead-story h3 a, #top-side h3 a, #latest-list h3 a");
      return links.length > 0;
    }, null, { timeout: 45000 });

    const homeLinks = await page.locator("#lead-story h3 a, #top-side h3 a, #latest-list h3 a").count();
    if (homeLinks < 1) throw new Error("Homepage story cards did not render.");

    const archive = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await archive.goto(base + "/published.html?smoke=" + Date.now(), { waitUntil: "domcontentloaded", timeout: 45000 });
    await archive.waitForFunction(() => document.querySelectorAll(".storycard h3 a[href*='stories/']").length > 0, null, { timeout: 45000 });
    const archiveLinks = archive.locator(".storycard h3 a[href*='stories/']");
    const archiveCount = await archiveLinks.count();
    if (archiveCount < 1) throw new Error("Published archive story cards did not render.");

    const firstLink = archiveLinks.first();
    const href = await firstLink.getAttribute("href");
    if (!href || !href.includes("stories/")) throw new Error("Published story card has no valid story destination.");

    const images = archive.locator(".storycard img.thumb");
    const imageCount = await images.count();
    let loadedImages = 0;
    for (let i = 0; i < Math.min(imageCount, 5); i += 1) {
      const img = images.nth(i);
      await img.scrollIntoViewIfNeeded();
      await img.evaluate((el) => el.decode().catch(() => {}));
      const ok = await img.evaluate((el) => el.complete && el.naturalWidth > 0);
      if (ok) loadedImages += 1;
    }
    if (imageCount > 0 && loadedImages === 0) throw new Error("No tested archive card image loaded, including its fallback.");

    await Promise.all([page.close(), archive.close()]);
    if (errors.length) throw new Error("Browser JavaScript errors: " + errors.join(" | "));
    console.log(JSON.stringify({ cloudflareHomepage: response.status(), homepageStoryCards: homeLinks, archiveStoryCards: archiveCount, testedImages: Math.min(imageCount, 5), loadedImages, firstStoryHref: href, javascriptErrors: errors.length }, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
