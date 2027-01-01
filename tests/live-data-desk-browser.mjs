import { chromium } from "playwright";

// Production runs call the live Supabase function; preview runs use a mocked read-only response.
const base = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/$/, "");
const production = new URL(base).hostname === "ironteal.pages.dev";
const browser = await chromium.launch({ headless: true });
const failures = [];
const modules = [
  { name: "markets", container: "#market-news", title: "Business reporting", id: "6f6712f1-a2cd-495e-85ff-b5420acd4886" },
  { name: "sports", container: "#sports-news", title: "Football reporting", id: "7beb8e63-d014-438e-a8f2-0383c6b112b6" },
  { name: "fashion", container: "#fashion-feed", title: "Fashion reporting", id: "84a11fdf-c36d-4988-b7c1-da1e88b5fa5a" },
  { name: "music", container: "#music-feed", title: "Music reporting", id: "fffa0589-64ab-4af0-9693-a8ed6d9901b8" },
  { name: "technology", container: "#technology-feed", title: "Technology reporting", id: "d40e5842-4b4a-4cb4-8bdb-75555ed026c7" },
  { name: "world", container: "#world-feed", title: "World reporting", id: "61e08d7e-9f04-4059-bcfa-8db47ef0d396" },
  { name: "tourism", container: "#tourism-feed", title: "Tourism reporting", id: "7bfbc36d-3748-4c04-8b85-c0871f740518" },
  { name: "jobs", container: "#jobs-feed", title: "Jobs reporting", id: "ec03038d-b96b-43a3-aaf4-f648660c499f" }
];

try {
  const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
  page.on("pageerror", error => failures.push("JavaScript error: " + error.message));

  if (!production) {
    await page.route("**/functions/v1/live-data**", async route => {
      const module = new URL(route.request().url()).searchParams.get("module");
      const item = modules.find(x => x.name === module);
      if (!item) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: "Unknown test module" }) });
      const story = { title: "Test " + item.title, url: base + "/story.html?id=" + item.id, summary: "Published CMS coverage test.", published_at: "2027-01-01T08:00:00Z", source: "IronTeal CMS" };
      let payload;
      if (module === "markets") payload = { ok: true, module, status: "partial", provider: "IronTeal CMS", source: "IronTeal published business coverage", as_of: "2027-01-01T08:00:00Z", reporting_period: "Latest published reporting", nse_status: "setup_required", fx_status: "setup_required", data: { indices: [], securities: [], fx: [], news_items: [story] } };
      else if (module === "sports") payload = { ok: true, module, status: "partial", provider: "IronTeal CMS", source: "IronTeal published football coverage", as_of: "2027-01-01T08:00:00Z", reporting_period: "Latest published reporting", data: { standings: [], matches: [], scorers: [], news_items: [story] } };
      else payload = { ok: true, module, status: "partial", provider: "IronTeal CMS", source: "IronTeal published stories", as_of: "2027-01-01T08:00:00Z", reporting_period: "Latest published reporting", data: { items: [story] } };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
    });
  }

  const response = await page.goto(base + "/live-data.html", { waitUntil: "domcontentloaded", timeout: 45000 });
  if (!response || !response.ok()) throw new Error("Live Data Desk returned " + (response && response.status()));

  for (const item of modules) {
    const status = page.locator("#" + item.name + "-status");
    await status.waitFor({ state: "visible", timeout: 15000 });
    await page.waitForFunction(name => {
      const node = document.getElementById(name + "-status");
      return node && !/checking/i.test(node.textContent || "");
    }, item.name, { timeout: 30000 });
    const cards = page.locator(item.container + " .ld-story");
    if (!production || item.name === "markets" || item.name === "sports") {
      await cards.first().waitFor({ state: "visible", timeout: 20000 });
      const link = cards.first().locator("h3 a");
      const href = await link.getAttribute("href");
      if (!href) throw new Error(item.name + " CMS story is not clickable");
      const target = new URL(href, base);
      if (target.pathname !== "/story.html" || !target.searchParams.get("id")) throw new Error(item.name + " story points to an invalid reader route: " + href);
      const storyResponse = await page.request.get(target.href, { timeout: 30000 });
      if (!storyResponse.ok()) throw new Error(item.name + " story reader route returned " + storyResponse.status());
      console.log("PASS " + item.name + ": CMS story card links to a working story.html?id= page.");
    } else {
      const empty = page.locator(item.container + " .ld-empty");
      const hasCards = await cards.count();
      if (!hasCards && !(await empty.count())) throw new Error(item.name + " has neither published stories nor a clear empty-state explanation");
      console.log("PASS " + item.name + ": section reports its published-story or empty state.");
    }
  }
  await page.close();
} catch (error) {
  failures.push(String(error));
}
await browser.close();
if (failures.length) {
  failures.forEach(error => console.error("FAIL " + error));
  process.exit(1);
}
