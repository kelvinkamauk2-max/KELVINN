import { chromium } from "playwright";

const base = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/$/, "");
const browser = await chromium.launch({ headless: true });
const failures = [];
async function decodeWithTimeout(locator, label) {
  await locator.scrollIntoViewIfNeeded();
  const source = await locator.getAttribute("src");
  let timer;
  try {
    await Promise.race([
      locator.evaluate(img => img.decode()),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label + " image decode timed out: " + source)), 15000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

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
    await decodeWithTimeout(image, "Live Data People cover");
    const dimensions = await image.evaluate(img => ({ width: img.naturalWidth, height: img.naturalHeight }));
    if (!dimensions.width || !dimensions.height) throw new Error("Profile cover image did not load");
    console.log("PASS live-data People & Personalities (" + viewport.width + "px): " + count + "; story link and cover image verified.");
    await page.close();

    const newsroom = await browser.newPage({ viewport });
    newsroom.on("pageerror", error => failures.push("newsroom: " + error.message));
    const newsroomResponse = await newsroom.goto(base + "/newsroom.html?cat=People%20%26%20Personalities", { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!newsroomResponse || !newsroomResponse.ok()) throw new Error("Newsroom page returned " + (newsroomResponse && newsroomResponse.status()));
    await newsroom.waitForFunction(() => {
      const chip = Array.from(document.querySelectorAll("#chips .chip")).find(x => x.textContent.includes("People & Personalities"));
      const number = chip && chip.querySelector(".chipn");
      return number && number.textContent.trim() !== "0";
    }, { timeout: 20000 });
    const peopleChip = newsroom.locator("#chips .chip").filter({ hasText: "People & Personalities" });
    const chipCount = (await peopleChip.locator(".chipn").innerText()).trim();
    if (chipCount !== "1") throw new Error("Newsroom People & Personalities count should be 1; displayed " + chipCount);
    const publishedCard = newsroom.locator("#results-list .item").filter({ hasText: "A New Year. A New Age. A Founder’s Story" });
    await publishedCard.waitFor({ state: "visible", timeout: 10000 });
    const publishedHref = await publishedCard.locator("h3 a").getAttribute("href");
    if (!publishedHref || !publishedHref.includes("8f31bb0b-510f-4397-a33e-fd342d488167")) throw new Error("Newsroom People result does not link to the published CMS story");
    const newsroomImage = publishedCard.locator("img.item-cover");
    if (await newsroomImage.count() !== 1) throw new Error("Newsroom People result is missing its cover image");
    if (await publishedCard.locator(".photo-credit").count() !== 1) throw new Error("Newsroom People cover credit is missing");
    await decodeWithTimeout(newsroomImage, "Newsroom People cover");
    if (!(await newsroomImage.evaluate(img => img.naturalWidth > 0))) throw new Error("Newsroom People cover image did not load");
    console.log("PASS newsroom People & Personalities (" + viewport.width + "px): count 1; published story, link and cover verified.");
    await newsroom.close();
  }
} catch (error) {
  failures.push(String(error));
}
await browser.close();
if (failures.length) {
  failures.forEach(error => console.error("FAIL " + error));
  process.exit(1);
}
