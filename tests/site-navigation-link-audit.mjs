import { chromium } from "playwright";

const base = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/$/, "");
const routes = [
  "/", "/live-data.html", "/kenya.html", "/newsroom.html", "/published.html",
  "/special-features.html", "/community.html", "/following.html", "/living-globe.html",
  "/about.html", "/policies.html", "/mind-games.html", "/search.html",
  "/story.html?id=8f31bb0b-510f-4397-a33e-fd342d488167", "/help.html",
  "/media-kit.html", "/advertise.html", "/board.html", "/dashboard.html", "/desk.html", "/editorial-studio.html", "/news-bots.html", "/revenue.html", "/members-admin.html", "/research-copilot.html", "/newsletter-campaigns.html", "/newsletter.html", "/messages.html", "/notifications.html", "/profile.html", "/reader.html", "/saved.html", "/login.html", "/members.html", "/account.html"
];
const browser = await chromium.launch({ headless: true });
const failures = [];
const targets = new Map();
const pageErrors = [];
try {
  for (const route of routes) {
    const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
    page.on("pageerror", error => pageErrors.push(route + ": " + error.message));
    const response = await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!response || response.status() >= 400) {
      failures.push(route + " returned " + (response && response.status()));
      await page.close();
      continue;
    }
    const issues = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll("a[href]").forEach(a => {
        const href = a.getAttribute("href") || "";
        if (!href || href === "#" || /^(javascript:|mailto:|tel:)/i.test(href)) return;
        const label = (a.getAttribute("aria-label") || a.getAttribute("title") || a.textContent || a.querySelector("img")?.getAttribute("alt") || "").trim();
        if (!label) out.push("unlabelled link: " + href);
      });
      document.querySelectorAll("button").forEach(b => {
        const label = (b.getAttribute("aria-label") || b.getAttribute("title") || b.textContent || "").trim();
        if (!label && !b.disabled) out.push("unlabelled button");
      });
      document.querySelectorAll("img").forEach(img => {
        if (!img.hasAttribute("alt")) out.push("image missing alt: " + (img.getAttribute("src") || ""));
      });
      return { issues: out, links: Array.from(document.querySelectorAll("a[href]")).map(a => a.getAttribute("href")) };
    });
    issues.issues.forEach(x => failures.push(route + ": " + x));
    for (const href of issues.links) {
      if (!href || href === "#" || /^(javascript:|mailto:|tel:)/i.test(href)) continue;
      try {
        const u = new URL(href, base + route);
        if (u.origin !== new URL(base).origin) continue;
        const key = u.pathname + u.search;
        if (!targets.has(key)) targets.set(key, { url: u.href, sources: [] });
        targets.get(key).sources.push(route);
      } catch {}
    }
    console.log("PASS page rendered and controls/labels inspected: " + route);
    await page.close();
  }

  const checks = Array.from(targets.values());
  const requestContext = await browser.newContext();
  for (let i = 0; i < checks.length; i += 8) {
    const batch = checks.slice(i, i + 8);
    const results = await Promise.all(batch.map(async item => {
      try {
        const response = await requestContext.request.get(item.url, { timeout: 30000, maxRedirects: 5 });
        return { item, status: response.status() };
      } catch (error) {
        return { item, error: String(error) };
      }
    }));
    for (const result of results) {
      if (result.error || result.status >= 400) {
        failures.push("broken internal destination " + result.item.url + " from " + result.item.sources.join(", ") + (result.error || " HTTP " + result.status));
      } else {
        console.log("PASS internal destination " + result.item.url + " (" + result.status + ")");
      }
    }
  }
  await requestContext.close();
} catch (error) {
  failures.push(String(error));
}
await browser.close();
if (pageErrors.length) failures.push(...pageErrors.map(x => "JavaScript error: " + x));
console.log(JSON.stringify({ pages: routes.length, internalDestinations: targets.size, failures }, null, 2));
if (failures.length) process.exit(1);
