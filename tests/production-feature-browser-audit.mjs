import { chromium } from "playwright";
const base = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/$/, "");
const stateB64 = process.env.PLAYWRIGHT_STORAGE_STATE_B64 || "";
const browser = await chromium.launch({ headless: true });
const failures = [];
const results = [];
const note = (name, detail = "") => { results.push({ name, status: "PASS", detail }); console.log("PASS " + name + (detail ? " — " + detail : "")); };
const fail = (name, error) => { failures.push({ name, error: String(error) }); console.error("FAIL " + name + " — " + error); };

async function pageAt(path, viewport, disableJavaScript = false) {
  const context = await browser.newContext({ viewport, javaScriptEnabled: !disableJavaScript, ...(stateB64 ? { storageState: JSON.parse(Buffer.from(stateB64, "base64").toString("utf8")) } : {}) });
  const page = await context.newPage();
  page.on("pageerror", e => failures.push({ name: path + " page error", error: e.message }));
  const response = await page.goto(base + path, { waitUntil: "domcontentloaded", timeout: 45000 });
  if (!response || !response.ok()) throw new Error(path + " returned " + (response && response.status()));
  return { context, page };
}

async function auditInternalLinks(page, selector, label) {
  const links = await page.locator(selector).evaluateAll(nodes => nodes.map(a => ({
    href: a.getAttribute("href"),
    label: (a.innerText || a.getAttribute("aria-label") || "").trim()
  })));
  for (const link of links) {
    if (!link.href) throw new Error(label + " contains a link without href: " + link.label);
    const target = new URL(link.href, page.url());
    if (!["http:", "https:"].includes(target.protocol) || target.origin !== new URL(base).origin) continue;
    const response = await page.request.get(target.href, { timeout: 20000 });
    if (!response.ok()) throw new Error(label + " link failed (" + response.status() + "): " + target.href);
    if (target.hash) {
      const id = decodeURIComponent(target.hash.slice(1));
      if (target.pathname === new URL(page.url()).pathname) {
        const found = await page.locator("[id]").evaluateAll((nodes, wanted) => nodes.some(node => node.id === wanted), id);
        if (!found) throw new Error(label + " fragment target missing: " + target.href);
      } else {
        const html = await response.text();
        if (!html.includes('id="' + id + '"') && !html.includes("id='" + id + "'") &&
            !html.includes('name="' + id + '"') && !html.includes("name='" + id + "'")) {
          throw new Error(label + " destination fragment missing: " + target.href);
        }
      }
    }
  }
  note(label + " internal links", links.length + " anchors checked for destinations and fragments");
}

try {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const label = viewport.width + "px";

    // Source-led topic guides: check every expected guide is injected and usable.
    {
      const { context, page } = await pageAt("/live-data.html", viewport);
      await page.waitForSelector("#people .topic-guide", { timeout: 12000 });
      const keys = ["markets", "sports", "fashion", "music", "technology", "world", "kenya", "tourism", "jobs", "people"];
      for (const key of keys) {
        const guide = page.locator("#" + key + " .topic-guide");
        if (await guide.count() !== 1) throw new Error("Missing topic guide: " + key);
        const first = guide.locator("details.topic-guide-card").first();
        await first.locator("summary").click();
        if (!(await first.evaluate(n => n.open))) throw new Error("Guide card did not expand: " + key);
      }
      const peopleTitle = await page.locator("#people .topic-guide h3").innerText();
      if (!peopleTitle.includes("People & Personalities")) throw new Error("People desk guide title mismatch");
      await page.waitForFunction(() => ((document.querySelector("#people-count") || {}).textContent || "").endsWith(" published"), { timeout: 20000 });
      const peopleCountLabel = await page.locator("#people-count").innerText();
      const peopleCount = Number(peopleCountLabel.split(" ")[0] || 0);
      if (peopleCount < 1) throw new Error("People & Personalities published count is zero despite the published CMS profile");
      const profileLink = page.locator("#people-feed article.ld-story h3 a").first();
      if (await profileLink.count() !== 1) throw new Error("Published People profile card/link missing");
      const profileHref = await profileLink.getAttribute("href");
      if (!(profileHref || "").startsWith("story.html?id=")) throw new Error("People profile does not link to the story reader: " + profileHref);
      const profileImage = page.locator("#people-feed article.ld-story img").first();
      if (await profileImage.count() !== 1) throw new Error("Published People profile cover image missing");
      await profileImage.evaluate(img => img.decode());
      if (!(await profileImage.evaluate(img => img.naturalWidth > 0))) throw new Error("Published People profile cover failed to decode");
      const profileResponse = await page.request.get(new URL(profileHref, page.url()).href, { timeout: 20000 });
      if (!profileResponse.ok()) throw new Error("People profile story destination returned " + profileResponse.status());
      await auditInternalLinks(page, "header a[href], nav a[href]", "Live Data Desk (" + label + ")");
      note("topic guides + People desk (" + label + ")", keys.length + " guides rendered; count " + peopleCountLabel + "; profile story link resolves");
      await context.close();
    }

    // Community: guidance is visible and search remains interactive.
    {
      const { context, page } = await pageAt("/community.html", viewport);
      await page.locator("#community-guide-title").waitFor({ state: "visible", timeout: 10000 });
      const principles = await page.locator(".community-principle").count();
      if (principles < 4) throw new Error("Expected four community safety principles, found " + principles);
      await page.locator("#member-search").fill("ironTeal-browser-audit-no-match");
      if (!(await page.locator("#community-count").innerText()).includes("0 members")) {
        // Empty member directory may display zero; if a member list is delayed, the input still must be accepted.
        await page.waitForTimeout(500);
      }
      if (await page.locator("#member-search").inputValue() !== "ironTeal-browser-audit-no-match") throw new Error("Community search input did not retain query");
      note("community safety guidance + search (" + label + ")", principles + " principles; search accepts input");
      await context.close();
    }

    // Following: verify private-network guidance without invoking unfollow or follow mutations.
    {
      const { context, page } = await pageAt("/following.html", viewport, true);
      const guide = page.locator("#following-guide-title");
      if (await guide.count() !== 1) throw new Error("Following guide missing from served page");
      // JavaScript is disabled to avoid auth redirects; clear the anti-flash class that theme.js normally removes.
      await page.evaluate(() => document.documentElement.classList.remove("it-pending"));
      await guide.waitFor({ state: "visible", timeout: 5000 });
      const text = await page.locator(".following-guide").innerText();
      if (!/private to your signed-in account/i.test(text) || !/remove a follow at any time/i.test(text)) {
        throw new Error("Following privacy and control guidance is incomplete");
      }
      note("private Following guidance (" + label + ")", "privacy and unfollow-control explanation present; no account mutation invoked");
      await context.close();
    }
  }

  // Homepage header links and section anchors must resolve to real destinations.
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const { context, page } = await pageAt("/index.html", viewport);
    await auditInternalLinks(page, "header a[href]", "Homepage header (" + viewport.width + "px)");
    await context.close();
  }

  // Dashboard is editor/admin-gated. Use an explicitly supplied, short-lived
  // Playwright storage state only; never bypass auth or write credentials.
  {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      javaScriptEnabled: !!stateB64,
      ...(stateB64 ? { storageState: JSON.parse(Buffer.from(stateB64, "base64").toString("utf8")) } : {})
    });
    const page = await context.newPage();
    page.on("pageerror", e => failures.push({ name: "dashboard page error", error: e.message }));
    const response = await page.goto(base + "/dashboard.html", { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!response || !response.ok()) throw new Error("Dashboard route returned " + (response && response.status()));
    if (!stateB64) {
      if (await page.locator("#gate").count() !== 1 || await page.locator("#dash").count() !== 1) throw new Error("Dashboard gate shell is missing");
      note("dashboard access gate", "route serves; authenticated KPI click-through requires an authorized storage state");
      console.log("SKIP dashboard KPI click-through: PLAYWRIGHT_STORAGE_STATE_B64 is not configured.");
    } else {
      await page.waitForFunction(() => {
        const dash = document.querySelector("#dash");
        return dash && !dash.hidden && document.querySelectorAll("#kpis a.dash-kpi").length >= 6;
      }, { timeout: 15000 });
      const cards = page.locator("#kpis a.dash-kpi");
      const count = await cards.count();
      if (count < 6) throw new Error("Expected six KPI cards, found " + count);
      const expected = ["#office", "#review-list", "#approved-list", "desk.html", "#published-list", "#rhythm"];
      for (let i = 0; i < expected.length; i++) {
        const card = cards.nth(i);
        const href = await card.getAttribute("href");
        if (href !== expected[i]) throw new Error("KPI " + i + " destination mismatch: " + href);
        await card.focus();
        if (!(await card.evaluate(el => el === document.activeElement))) throw new Error("KPI " + i + " cannot receive keyboard focus");
      }
      await cards.nth(1).click();
      if (!page.url().includes("#review-list")) throw new Error("Review KPI did not navigate to review list");
      note("authenticated dashboard KPI links", "six destinations verified; keyboard focus and review click-through passed");
    }
    await context.close();
  }
} catch (e) {
  fail("production feature browser audit", e);
} finally {
  await browser.close();
  console.log(JSON.stringify({ target: base, results, failures }, null, 2));
}
if (failures.length) process.exit(1);
