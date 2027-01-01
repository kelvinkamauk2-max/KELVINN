import { chromium } from "playwright";

const base = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/$/, "");
// Preview deployments intentionally keep production canonical URLs.
const canonicalBase = new URL(base).hostname === "ironteal.pages.dev"
  ? base
  : "https://ironteal.pages.dev";
const expectedMarker = "og/newsroom-card.png";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function decodeWithin(promise, label, timeoutMs = 10000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label + " did not decode within " + timeoutMs + "ms.")), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function safeDiagnosticUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    for (const key of url.searchParams.keys()) {
      if (/(token|secret|password|signature|authorization|api[_-]?key|session|credential|code)/i.test(key)) {
        url.searchParams.set(key, "[REDACTED]");
      }
    }
    return url.toString();
  } catch {
    return String(rawUrl).slice(0, 2000);
  }
}

function captureHttpFailures(page, pageLabel, httpFailures) {
  page.on("response", (response) => {
    if (response.status() < 400) return;
    const request = response.request();
    let frameUrl = "";
    try {
      frameUrl = request.frame()?.url() || "";
    } catch {
      // Worker and detached-frame requests may not expose a live frame.
    }
    httpFailures.push({
      status: response.status(),
      statusText: response.statusText(),
      url: safeDiagnosticUrl(response.url()),
      method: request.method(),
      resourceType: request.resourceType(),
      page: pageLabel,
      frameUrl: frameUrl ? safeDiagnosticUrl(frameUrl) : null
    });
  });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  const consoleErrors = [];
  const httpFailures = [];
  captureHttpFailures(page, "homepage", httpFailures);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text().slice(0, 500));
  });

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

    // Ensure Cloudflare Pages serves the sign-in and protected editorial HTML
    // routes. Authentication remains enforced by each page's Supabase role gate.
    const protectedRoutes = ["/login.html", "/members.html", "/admin.html", "/dashboard.html", "/board.html", "/growth.html", "/messages.html", "/research-copilot.html", "/living-globe-moderation.html"];
    const routeChecks = [];
    for (const route of protectedRoutes) {
      // Keep JavaScript disabled on the moderator shell check so its legitimate
      // editor/admin redirect does not navigate away before the static HTML is inspected.
      const check = route === "/living-globe-moderation.html"
        ? await browser.newPage({ javaScriptEnabled: false })
        : await browser.newPage();
      captureHttpFailures(check, route, httpFailures);
      const routeResponse = await check.goto(base + route + "?smoke=" + Date.now(), {
        waitUntil: "domcontentloaded", timeout: 45000
      });
      const routeTitle = await check.title();
      if (!routeResponse?.ok()) {
        throw new Error("Cloudflare Pages did not serve " + route + " (HTTP " + (routeResponse?.status() || "no response") + ").");
      }
      if (!routeTitle || /error|access denied|just a moment/i.test(routeTitle)) {
        throw new Error("Cloudflare challenge or error page intercepted " + route + " (title: " + routeTitle + ").");
      }
      if (route === "/login.html") {
        if (await check.locator("#login-form").count() !== 1 ||
            await check.locator('input[name="email"]').count() !== 1 ||
            await check.locator("#login-password").count() !== 1 ||
            await check.locator("#turnstile").count() !== 1) {
          throw new Error("Login form or its Cloudflare verification mount is missing.");
        }
      }
      if (route === "/members.html") {
        if (await check.locator("#join-form").count() !== 1 ||
            await check.locator('input[name="full_name"]').count() !== 1 ||
            await check.locator('input[name="email"]').count() !== 1 ||
            await check.locator("#turnstile").count() !== 1) {
          throw new Error("Reader registration form or its Cloudflare verification mount is missing.");
        }
      }
      if (route === "/living-globe-moderation.html") {
        if (await check.locator("#mod-queue").count() !== 1 ||
            await check.locator("#mod-audit").count() !== 1) {
          throw new Error("Protected Living Globe moderation workspace is missing its queue or audit region.");
        }
      }
      routeChecks.push({ route, status: routeResponse.status(), title: routeTitle });
      await check.close();
    }

    // Public-facing pages are checked as well as the protected HTML shells.
    // This catches missing routes without attempting to sign in or mutate data.
    const publicRoutes = ["/newsroom.html", "/newsroom-next.html", "/work.html", "/write.html", "/help.html", "/policies.html", "/advertise.html", "/media-kit.html", "/about.html", "/living-globe.html", "/live-data.html", "/special-features.html"];
    for (const route of publicRoutes) {
      const check = await browser.newPage();
      captureHttpFailures(check, route, httpFailures);
      check.on("pageerror", (error) => errors.push(route + ": " + error.message));
      const routeResponse = await check.goto(base + route + "?smoke=" + Date.now(), {
        waitUntil: "domcontentloaded", timeout: 45000
      });
      const routeTitle = await check.title();
      if (!routeResponse?.ok()) {
        throw new Error("Cloudflare Pages did not serve public route " + route + " (HTTP " + (routeResponse?.status() || "no response") + ").");
      }
      if (!routeTitle || /error|access denied|just a moment/i.test(routeTitle)) {
        throw new Error("Unexpected error page at " + route + " (title: " + routeTitle + ").");
      }

      if (route === "/live-data.html") {
        await check.setViewportSize({ width: 390, height: 844 });
        const mobileOverflow = await check.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        if (mobileOverflow) throw new Error("Live Data Desk overflows horizontally at a 390px mobile viewport.");
        for (const selector of ["#markets", "#sports", "#fashion", "#music", "#technology", "#world", "#tourism", "#jobs", "#sports-competition", "#market-history"]) {
          if (await check.locator(selector).count() !== 1) throw new Error("Live Data Desk is missing mobile module/control " + selector + ".");
        }
      }
      if (route === "/special-features.html") {
        await check.setViewportSize({ width: 390, height: 844 });
        const mobileOverflow = await check.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        if (mobileOverflow) throw new Error("Special Features overflows horizontally at a 390px mobile viewport.");
      }

      if (route === "/newsroom.html") {
        if (await check.locator("#kenya-focus").count() !== 1 ||
            await check.locator("#kenya-latest").count() !== 1 ||
            await check.locator("#kenya-achievement-headlines").count() !== 1) {
          throw new Error("Newsroom is missing the dedicated Kenya focus, latest-headlines or achievement stream.");
        }
        if (!(await check.evaluate(() => window.IronTealKenyaNews &&
            typeof window.IronTealKenyaNews.select === "function"))) {
          throw new Error("Kenya publisher-screening helper did not load on the newsroom.");
        }
        await check.waitForFunction(() => {
          const status = document.querySelector("#kenya-updated");
          const cards = document.querySelectorAll("#kenya-latest .item");
          return status && !status.textContent.includes("Loading") && cards.length > 0;
        }, null, { timeout: 30000 });
        if (await check.locator("#kenya-focus .cols .item").count() !== 4) {
          throw new Error("Kenya newsroom is missing one or more official, source-linked national benchmarks.");
        }
      }

      if (route === "/living-globe.html") {
        if (await check.locator("#globe").count() !== 1 ||
            await check.locator("#globe-discussions").count() !== 1 ||
            !(await check.evaluate(() => window.IT_LIVING_GLOBE_DISCUSSIONS_ENABLED === true))) {
          throw new Error("Living Globe must serve the interactive map with the verified public discussion feature enabled.");
        }
        await check.waitForFunction(() => {
          const status = document.querySelector("[data-discussion-status]");
          return status && status.textContent.startsWith("Community discussion ·");
        }, null, { timeout: 20000 });
        if (!(await check.locator("[data-discussion-login]").isVisible()) ||
            !(await check.locator("[data-discussion-composer]").isHidden())) {
          throw new Error("Guests must be able to read discussions but must sign in before posting.");
        }
      }
      if (route === "/policies.html") {
        if (await check.locator("#living-globe-community").count() !== 1) {
          throw new Error("Policies page must expose the Living Globe community guidelines.");
        }
      }

      if (route === "/about.html") {
        if (await check.locator("#about-ironteal").count() !== 1 ||
            await check.locator("#contact").count() !== 1 ||
            await check.locator("#living-globe").count() !== 1) {
          throw new Error("About page must expose the About, Contact and Living Globe sections.");
        }
        if (await check.locator("a[href='living-globe.html']").count() < 1) {
          throw new Error("About page is missing its Living Globe entry link.");
        }
      }

      if (route === "/newsroom-next.html") {
        const roadmapText = await check.locator(".future-section").innerText();
        const plannedCount = await check.locator(".future-status").filter({ hasText: "PLANNED CAPABILITY" }).count();
        const safeguardCount = await check.locator(".future-status").filter({ hasText: "ALWAYS REQUIRED" }).count();
        if (plannedCount !== 3 || safeguardCount !== 1 || (await check.locator(".future-status").count()) !== 4) {
          throw new Error("Next newsroom roadmap must show three planned capabilities and one mandatory human editorial safeguard.");
        }
        if (roadmapText.includes("NOT CONNECTED") || !roadmapText.includes("not tools currently available")) {
          throw new Error("Next newsroom roadmap contains stale or misleading availability wording.");
        }
        if (await check.locator(".future-cards article").count() !== 4) {
          throw new Error("Next newsroom roadmap must retain all four editorial capability and safeguard cards.");
        }
      }

      if (route === "/advertise.html") {
        const advertisingText = await check.locator("main").innerText();
        const description = await check.locator('meta[name="description"]').getAttribute("content") || "";
        const canonical = await check.locator('link[rel="canonical"]').getAttribute("href");
        if (!advertisingText.includes("Audience figures and campaign outcomes are shared only when supported by verified data.")) {
          throw new Error("Advertise page is missing the verified-audience transparency statement.");
        }
        if (/global newsroom read by journalists, professionals|Reach the IronTeal readership/i.test(advertisingText + " " + description)) {
          throw new Error("Advertise page contains unsupported readership claims.");
        }
        if (canonical !== "https://ironteal.pages.dev/advertise") {
          throw new Error("Advertise page canonical URL is inconsistent: " + canonical);
        }
        if (await check.locator("#ad-form").count() !== 1 ||
            await check.locator("#payment-submit-form").count() !== 1) {
          throw new Error("Advertise booking or payment-reference form is missing.");
        }
      }

      if (route === "/media-kit.html") {
        const mediaKitText = await check.locator("main").innerText();
        if (!mediaKitText.includes("We do not claim a large readership, audited reach, or guaranteed impressions.")) {
          throw new Error("Media kit is missing its audience-transparency statement.");
        }
        if (!mediaKitText.includes("These are proposed founding-partner categories, not existing customer relationships.")) {
          throw new Error("Media kit does not distinguish proposed partner categories from existing customers.");
        }
      }

      if (route === "/work.html") {
        const contactForm = check.locator("#iron-contact-form");
        if (await contactForm.count() !== 1) throw new Error("Work page contact form is missing or duplicated.");
        if (await check.locator('a[href^="mailto:"]').count() < 1 || await check.locator('a[href*="wa.me"]').count() < 1) {
          throw new Error("Work page email/WhatsApp fallback contacts are missing.");
        }
        // Exercise the unconfigured state only. This must not send a network
        // request or pretend a message was delivered before Formspree is set.
        await check.locator("#contact-name").fill("IronTeal smoke test");
        await check.locator("#contact-email").fill("smoke-test@example.com");
        await check.locator("#contact-topic").selectOption({ label: "General feedback" });
        await check.locator("#contact-message").fill("Automated form readiness check. This is not a real enquiry.");
        await contactForm.locator('button[type="submit"]').click();
        const formStatus = await check.locator("#contact-form-status").innerText();
        if (!/being connected|email or whatsapp/i.test(formStatus)) {
          throw new Error("Contact form did not show its safe unconfigured fallback state: " + formStatus);
        }
      }

      routeChecks.push({ route, status: routeResponse.status(), title: routeTitle });
      await check.close();
    }

    await page.waitForFunction(() => {
      const links = document.querySelectorAll("#lead-story h3 a, #top-side h3 a, #latest-list h3 a");
      return links.length > 0;
    }, null, { timeout: 45000 });

    const homeStoryLinks = page.locator("#lead-story h3 a, #top-side h3 a, #latest-list h3 a");
    const homeLinks = await homeStoryLinks.count();
    if (homeLinks < 1) throw new Error("Homepage story cards did not render.");
    const homeLinksValid = await homeStoryLinks.evaluateAll((links) =>
      links.every((a) => a.href.includes("/story.html?id="))
    );
    if (!homeLinksValid) throw new Error("A homepage story card does not use the live story reader.");

    // Explicitly exercise both links in the Founder’s Birthday top-story feature.
    const birthdayLinks = page.locator("#founder-birthday-top-story a[href*='story.html?id=']");
    if (await birthdayLinks.count() !== 2) throw new Error("The homepage Founder’s Birthday feature must expose both its cover and read link.");
    const birthdayLinkIds = await birthdayLinks.evaluateAll((links) =>
      links.map((a) => new URL(a.href).searchParams.get("id"))
    );
    if (!birthdayLinkIds.every((id) => id === "8f31bb0b-510f-4397-a33e-fd342d488167")) {
      throw new Error("The Founder’s Birthday homepage links do not point to the published story record.");
    }
    const birthdayPage = await browser.newPage();
    captureHttpFailures(birthdayPage, "Founder’s Birthday story reader", httpFailures);
    const birthdayUrl = await birthdayLinks.first().evaluate((a) => a.href);
    const birthdayResponse = await birthdayPage.goto(birthdayUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!birthdayResponse?.ok()) {
      throw new Error("The Founder’s Birthday homepage link did not open (HTTP " + (birthdayResponse?.status() || "no response") + ").");
    }
    await birthdayPage.waitForFunction(() => {
      const headline = document.querySelector("#story h1");
      const status = document.querySelector("#story-status");
      return !!headline || (!!status && !status.hidden && !/loading the story/i.test(status.textContent || ""));
    }, null, { timeout: 45000 });
    const birthdayTitle = (await birthdayPage.locator("#story h1").first().textContent().catch(() => "") || "").trim();
    if (birthdayTitle !== "A New Year. A New Age. A Founder’s Story") {
      throw new Error("The Founder’s Birthday link did not render the expected published article: " + birthdayTitle);
    }
    const birthdayHero = birthdayPage.locator("#story img.hero");
    if (await birthdayHero.count() !== 1) throw new Error("The Founder’s Birthday story is missing its hero portrait.");
    await decodeWithin(birthdayHero.evaluate((img) => img.decode().catch(() => {})), "Founder birthday hero");
    const birthdayImage = await birthdayHero.evaluate((img) => ({ src: img.currentSrc || img.src, complete: img.complete, width: img.naturalWidth, height: img.naturalHeight }));
    if (!birthdayImage.complete || birthdayImage.width < 1 || birthdayImage.height < 1) {
      throw new Error("The Founder’s Birthday portrait failed to decode: " + JSON.stringify(birthdayImage));
    }
    const birthdayCoverRecord = await birthdayPage.evaluate(async () => {
      const response = await fetch("covers.json", { cache: "no-store" });
      const manifest = await response.json();
      const entry = manifest["story-8f31bb0b-510f-4397-a33e-fd342d488167"] || {};
      return { file: entry.file || "", url: entry.url || "", creator: entry.creator || "", license: entry.license || "", author_supplied: entry.author_supplied === true };
    });
    // The story renderer intentionally prefers the verified, locally served
    // manifest file and keeps the original author-supplied URL as provenance.
    // Compare the rendered hero to that selected file, not to the source URL.
    const expectedBirthdayCover = birthdayCoverRecord.file
      ? new URL(birthdayCoverRecord.file, canonicalBase + "/").href
      : birthdayCoverRecord.url;
    if (!birthdayCoverRecord.url || !birthdayCoverRecord.file || !birthdayCoverRecord.author_supplied ||
        birthdayCoverRecord.creator !== "Supplied by Kelvin Kamau" ||
        birthdayCoverRecord.license !== "Author permission for this IronTeal feature" ||
        !expectedBirthdayCover || birthdayImage.src !== expectedBirthdayCover || /newsroom-card\\.png/i.test(birthdayImage.src)) {
      throw new Error("The Founder’s Birthday story did not render its verified author-supplied manifest portrait: " + JSON.stringify({ actual: birthdayImage.src, expected: expectedBirthdayCover, manifest: birthdayCoverRecord }));
    }
    await birthdayPage.waitForFunction(() =>
      (document.querySelector("#story-photo-credit")?.textContent || "").includes("Author-supplied portrait"),
      null, { timeout: 20000 }
    );
    await birthdayPage.close();

    const reportingLinks = page.locator("#my-reporting .reporting-list a");
    const reportingCount = await reportingLinks.count();
    if (reportingCount < 2) throw new Error("Homepage My Reporting section did not render its KNA articles.");
    const reportingLinksValid = await reportingLinks.evaluateAll((links) => links.every((a) =>
      a.href.startsWith("https://www.kenyanews.go.ke/") && a.target === "_blank"
    ));
    if (!reportingLinksValid) throw new Error("A My Reporting link is missing its verified KNA destination.");

    const globalHeadlines = page.locator("#headlines-list a");
    await page.waitForFunction(() => document.querySelectorAll("#headlines-list a[href^='http']").length > 0, null, { timeout: 30000 });
    const globalHeadlineCount = await globalHeadlines.count();
    if (globalHeadlineCount < 1) throw new Error("Global headlines did not load from news.json.");
    const globalOutletCount = await globalHeadlines.evaluateAll((links) => new Set(links.map((a) => {
      const meta = a.parentElement?.querySelector(".muted");
      return meta?.textContent?.trim() || "";
    })).size);
    if (globalOutletCount < 1) throw new Error("Global headlines have no source attribution.");

    const archive = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    captureHttpFailures(archive, "/published.html", httpFailures);
    await archive.goto(base + "/published.html?smoke=" + Date.now(), { waitUntil: "domcontentloaded", timeout: 45000 });
    await archive.waitForFunction(() => document.querySelectorAll(".storycard h3 a[href*='story.html?id=']").length > 0, null, { timeout: 45000 });
    const archiveLinks = archive.locator(".storycard h3 a[href*='story.html?id=']");
    const archiveCount = await archiveLinks.count();
    if (archiveCount < 1) throw new Error("Published archive story cards did not render.");

    const firstLink = archiveLinks.first();
    const href = await firstLink.getAttribute("href");
    if (!href || !href.includes("story.html?id=")) throw new Error("Published story card does not use the live story reader destination.");

    // A visible href is not enough: open the first published story in the live
    // reader and verify that the actual article body renders from the published record.
    const storyPage = await browser.newPage();
    captureHttpFailures(storyPage, "published story reader", httpFailures);
    const storyUrl = new URL(href, archive.url()).toString();
    const storyResponse = await storyPage.goto(storyUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!storyResponse?.ok()) {
      throw new Error("Published story link did not open (HTTP " + (storyResponse?.status() || "no response") + "): " + storyUrl);
    }
    const storyTitle = (await storyPage.locator("article h1").first().textContent() || "").trim();
    const storyBody = (await storyPage.locator(".storybody").innerText().catch(() => "")).trim();
    if (!storyTitle) throw new Error("Published story page has no article headline: " + storyUrl);
    if (storyBody.length < 200 || /full text will be archived here shortly/i.test(storyBody)) {
      throw new Error("Published story page is missing its full article text: " + storyUrl);
    }
    await storyPage.close();

    // Verify the specifically repaired health-story cover in a real browser.
    // The database field and HTML src are not enough: require decoded image pixels.
    const healthStoryId = "653a235d-0006-4dea-970b-ffd5d0828251";
    const healthPage = await browser.newPage();
    captureHttpFailures(healthPage, "repaired health story", httpFailures);
    const healthResponse = await healthPage.goto(
      base + "/story.html?id=" + healthStoryId + "&smoke=" + Date.now(),
      { waitUntil: "domcontentloaded", timeout: 45000 }
    );
    if (!healthResponse?.ok()) {
      throw new Error("Repaired health story did not open (HTTP " + (healthResponse?.status() || "no response") + ").");
    }
    await healthPage.waitForFunction(() => {
      const headline = document.querySelector("#story h1");
      const status = document.querySelector("#story-status");
      return !!headline || (!!status && !status.hidden && !/loading the story/i.test(status.textContent || ""));
    }, null, { timeout: 45000 });
    const healthCanonical = await healthPage.locator('link[rel="canonical"]').getAttribute("href");
    if (healthCanonical !== canonicalBase + "/story.html?id=" + healthStoryId) {
      throw new Error("Repaired health story has an inconsistent canonical URL: " + healthCanonical);
    }
    const healthHero = healthPage.locator("article img.hero");
    if (await healthHero.count() !== 1) throw new Error("Repaired health story is missing its hero cover.");
    await decodeWithin(healthHero.evaluate((img) => img.decode().catch(() => {})), "Health story hero");
    const healthHeroState = await healthHero.evaluate((img) => ({
      src: img.currentSrc || img.src,
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight
    }));
    if (!healthHeroState.complete || healthHeroState.naturalWidth < 1 || healthHeroState.naturalHeight < 1) {
      throw new Error("Repaired health-story cover failed to load image pixels: " + JSON.stringify(healthHeroState));
    }
    await healthPage.close();


    // Verify every cover added in the latest curated recovery pass on its own live story page.
    // The manifest mapping, headline, exact image source, and decoded pixels must all agree.
    const recentCoverTargets = [
    {
      "id": "0907631c-4b19-481b-b96a-7b2ea05b42c4",
      "title": "African Customs Leaders and Trade Corridors Address Market and Financial Impacts of Regional Integration"
    },
    {
      "id": "0a2da72e-1d9e-4505-bbd0-26b23813beb6",
      "title": "Media and Publishing Economics Face Severe Headwinds Amid the Broader Artificial Intelligence Boom"
    },
    {
      "id": "19d8e81a-1b46-4547-9cbb-a6a00736c501",
      "title": "Enterprise AI Agents Face Severe Integration Hurdles and Growing Cybersecurity Risks"
    },
    {
      "id": "39c732a9-cc6f-49b6-9489-3e30c7669efd",
      "title": "Big Tech Faces Mounting Scrutiny and Cash Constraints Amid Unprecedented Artificial Intelligence Spending Surge"
    },
    {
      "id": "502e2e65-86ff-43bc-a684-464c833dbc7a",
      "title": "Enterprise AI Adoption Shifts Toward Production Scale and Measurable Financial Returns"
    },
    {
      "id": "5b8dd578-4dc6-47ff-8e94-dda74a9bb5de",
      "title": "Organized Prostate Cancer Testing Cuts Wait Times for MRI and Biopsy in Stockholm"
    },
    {
      "id": "661284f2-ba7d-4994-93c5-36ae0b2151b1",
      "title": "Renewable Energy Investment Surges as Grid Reliability Drives Advanced Storage Integration"
    },
    {
      "id": "6f6b318a-76e8-4456-b00a-528ea81a52cd",
      "title": "Trades Union Congress Warns Government Against Real-Terms Pay Cuts Amid Cost of Living Crisis"
    },
    {
      "id": "87842388-b61e-4e04-8941-32d53a9da988",
      "title": "Global Trade Tariffs and Supply Chains Face Renewed Turmoil Amid New U.S. Duties and Legal Shifts"
    },
    {
      "id": "96894b5f-8a3d-4ca5-851d-5fdaf1d860be",
      "title": "Nigerian Data Centres Form Coalition Ahead of Central Bank Payment Localisation Deadline"
    },
    {
      "id": "d11b49be-5fd3-4dc9-81cf-58c8a4f6cc94",
      "title": "Somalis Fear Impact of Trump's Threat to Block US Money Transfers to Somalia"
    },
    {
      "id": "d5f7ee74-8356-4597-bf57-c679e07f86a4",
      "title": "Global Central Banks Accelerate Rate Hikes Amid Energy Pressures and Persistent Inflation"
    },
    {
      "id": "f5bcca0c-9fb9-467b-9034-b1172b784aa6",
      "title": "Changing Weather and Intensifying Droughts Put Pressure on Kenya's Herders and Camels"
    },
    {
      "id": "8b83b5e9-dd30-426b-bdc5-83dc5c9eceec",
      "title": "Legendary French Automotive Designer Paul Bracq Dies at Age 92"
    },
    {
      "id": "064dfbd9-3f8c-486a-aabe-ad61b0b9508d",
      "title": "Global Risk Analytics Market Surges Toward USD 54.69 Billion Amid Escalating AI Cyber Threats",
      "sourceAliases": [
        "https://commons.wikimedia.org/wiki/Special:FilePath/SOC_Security_Monitors.jpg?width=1280"
      ]
    },
    {
      "id": "47f6ff31-48fb-416d-9703-cc79c6f9c20a",
      "title": "Holiday Classics Dominate Billboard Hot 100 as Mariah Carey Continues Historic Chart Reign"
    },
    {
      "id": "df7b0316-7235-4b85-b58c-eba229be15b0",
      "title": "AI-Accelerated Cyberattacks and Regulatory Pressures Drive Surging Global Cybersecurity and Risk Analytics Markets in 2026"
    },
    {
      "id": "c3f7d156-2ca4-4d40-b6d2-461dd3a3b61c",
      "title": "Global Climate Disasters Drive Economic Losses, Infrastructure Strain, and New Artificial Intelligence Response Initiatives"
    }
  ];
    const manifestResponse = await page.request.get(base + "/covers.json?smoke=" + Date.now());
    if (!manifestResponse.ok()) throw new Error("Live cover manifest is unavailable (HTTP " + manifestResponse.status() + ").");
    const liveCoverManifest = await manifestResponse.json();
    const recentCoverChecks = [];
    const sourceKey = (value) => {
      const parsed = new URL(value, base);
      return parsed.origin + parsed.pathname;
    };
    for (const target of recentCoverTargets) {
      const manifestEntry = liveCoverManifest["story-" + target.id];
      if (!manifestEntry || manifestEntry.title !== target.title || !manifestEntry.url) {
        throw new Error("Live cover manifest is missing or mis-maps story " + target.id + ".");
      }
      const coverPage = await browser.newPage();
      captureHttpFailures(coverPage, "curated cover " + target.id, httpFailures);
      const coverResponse = await coverPage.goto(
        base + "/story.html?id=" + target.id + "&smoke=cover-" + Date.now(),
        { waitUntil: "domcontentloaded", timeout: 45000 }
      );
      if (!coverResponse?.ok()) {
        throw new Error("Curated cover story did not open for " + target.id + " (HTTP " + (coverResponse?.status() || "no response") + ").");
      }
      await coverPage.waitForFunction(() => {
        const headline = document.querySelector("#story h1");
        const status = document.querySelector("#story-status");
        return !!headline || (!!status && !status.hidden && !/loading the story/i.test(status.textContent || ""));
      }, null, { timeout: 45000 });
      const renderedTitle = (await coverPage.locator("#story h1").first().textContent().catch(() => "") || "").replace(/\s+/g, " ").trim();
      if (!renderedTitle.includes(target.title)) {
        throw new Error("Curated cover story title mismatch for " + target.id + ": " + renderedTitle);
      }
      const hero = coverPage.locator("article img.hero");
      if (await hero.count() !== 1) throw new Error("Curated cover story is missing its single hero image: " + target.id);
      // Wait for the reader's ordered fallback chain to settle before
      // asserting the final source. decode() alone can reject on the first
      // failed URL while the error handler is still switching to a backup.
      await coverPage.waitForFunction(() => {
        const img = document.querySelector("article img.hero");
        return !img || (img.complete && (img.naturalWidth > 0 || img.dataset.brandUsed === "1"));
      }, null, { timeout: 15000 });
      const imageState = await hero.evaluate((img) => ({
        src: img.currentSrc || img.src,
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight
      }));
      const expectedSources = [manifestEntry.url, manifestEntry.original_url,
        manifestEntry.file ? base + "/" + manifestEntry.file.replace(/^\/+/, "") : null,
        ...(target.sourceAliases || [])]
        .filter(Boolean).map(sourceKey);
      if (!imageState.complete || imageState.naturalWidth < 1 || imageState.naturalHeight < 1 ||
          /newsroom-card\.png/i.test(imageState.src) || !expectedSources.includes(sourceKey(imageState.src))) {
        throw new Error("Curated cover image failed live source/pixel verification for " + target.id + ": " + JSON.stringify(imageState));
      }
      recentCoverChecks.push({ id: target.id, title: renderedTitle, src: imageState.src,
        naturalWidth: imageState.naturalWidth, naturalHeight: imageState.naturalHeight });
      await coverPage.close();
    }

    // Audit every published archive card against its own generated story page.
    // This is broader than the curated regression list above: all published covers
    // must load, and each story hero must use the same image as its archive card.
    let allStoryCoverSummary = { skipped: true, archiveStories: 0, storyPagesChecked: 0, storiesWithCoverPhotos: 0, brandedOrLegacyFallbacks: 0, failures: [], attributionWarnings: [] };
    if (base === canonicalBase) {
    const allPublishedCards = await archive.locator(".storycard").evaluateAll(async (cards) => {
      return await Promise.all(cards.map(async (card) => {
        const link = card.querySelector("h3 a[href*='story.html?id=']");
        const img = card.querySelector("img.thumb");
        if (!link || !img) return { id: null, title: "", href: "", image: null };
        img.loading = "eager";
        await Promise.race([img.decode().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 8000))]);
        const url = new URL(link.href);
        return {
          id: url.searchParams.get("id"),
          title: (link.textContent || "").replace(/\s+/g, " ").trim(),
          href: link.href,
          image: {
            src: img.currentSrc || img.src,
            complete: img.complete,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight
          }
        };
      }));
    });
    const allStoryCoverChecks = [];
    const allStoryCoverFailures = [];
    const allStoryAttributionWarnings = [];
    let nextCoverAudit = 0;
    async function auditPublishedCard(card) {
      if (!card.id || !card.title || !card.image) {
        allStoryCoverFailures.push({ id: card.id, reason: "Archive card is missing its story link, title, or image." });
        return;
      }
      const manifestEntry = liveCoverManifest["story-" + card.id];
      if (manifestEntry && manifestEntry.title !== card.title) {
        allStoryCoverFailures.push({ id: card.id, title: card.title, reason: "Cover manifest title does not match the published story.", manifestTitle: manifestEntry.title });
        return;
      }
      const manifestMatches = !!(manifestEntry && manifestEntry.title === card.title && manifestEntry.url);
      const imageSrc = card.image.src || "";
      const brandedFallback = /newsroom-card\.png/i.test(imageSrc);
      const thumbnailFallback = /\/thumbs\//i.test(imageSrc);
      const hasCoverPhoto = !brandedFallback && !thumbnailFallback;
      if (!card.image.complete || card.image.naturalWidth < 1 || card.image.naturalHeight < 1) {
        allStoryCoverFailures.push({ id: card.id, title: card.title, reason: "Archive cover failed to decode.", image: card.image });
        return;
      }
      if (manifestMatches && !hasCoverPhoto) {
        allStoryCoverFailures.push({ id: card.id, title: card.title, reason: "A manifest-backed cover exists but the archive displays a fallback.", image: card.image });
        return;
      }
      if (hasCoverPhoto && !manifestMatches) {
        allStoryAttributionWarnings.push({ id: card.id, title: card.title, warning: "Published cover has no exact matching entry in covers.json." });
      }
      if (manifestMatches && hasCoverPhoto) {
        const expectedSources = [manifestEntry.url, manifestEntry.original_url,
          manifestEntry.file ? new URL(manifestEntry.file, base).href : null].filter(Boolean);
        if (!expectedSources.some((source) => sourceKey(source) === sourceKey(imageSrc))) {
          allStoryCoverFailures.push({ id: card.id, title: card.title, reason: "Published cover URL does not match its attribution manifest entry.", image: imageSrc, expectedSources });
          return;
        }
      }
      if (manifestMatches && (!manifestEntry.creator || !manifestEntry.license || (!manifestEntry.author_supplied && !manifestEntry.landing))) {
        allStoryAttributionWarnings.push({ id: card.id, title: card.title, creator: manifestEntry.creator || null, license: manifestEntry.license || null, landing: manifestEntry.landing || null });
      }

      const coverPage = await browser.newPage();
      const storyPageErrors = [];
      coverPage.on("pageerror", (error) => storyPageErrors.push(error.message));
      captureHttpFailures(coverPage, "all-story-cover-audit " + card.id, httpFailures);
      try {
        const response = await coverPage.goto(card.href + (card.href.includes("?") ? "&" : "?") + "cover-audit=" + Date.now(), {
          waitUntil: "domcontentloaded", timeout: 45000
        });
        if (!response?.ok()) {
          allStoryCoverFailures.push({ id: card.id, title: card.title, reason: "Published story page did not open.", status: response?.status() || null });
          return;
        }
        await coverPage.waitForFunction(() => {
          const headline = document.querySelector("#story h1");
          const status = document.querySelector("#story-status");
          return !!headline || (!!status && !status.hidden && !/loading the story/i.test(status.textContent || ""));
        }, null, { timeout: 45000 });
        const renderedTitle = (await coverPage.locator("#story h1").first().textContent().catch(() => "") || "").replace(/\s+/g, " ").trim();
        if (renderedTitle !== card.title) {
          allStoryCoverFailures.push({ id: card.id, title: card.title, reason: "Published story title differs from archive title.", renderedTitle });
          return;
        }
        const hero = coverPage.locator("article img.hero");
        const heroCount = await hero.count();
        if (hasCoverPhoto && heroCount !== 1) {
          allStoryCoverFailures.push({ id: card.id, title: card.title, reason: "Covered archive story does not have exactly one article hero.", heroCount, archiveImage: imageSrc });
          return;
        }
        if (!hasCoverPhoto && heroCount !== 1) {
          allStoryCoverFailures.push({ id: card.id, title: card.title, reason: "Story page does not show the branded fallback for a story without a verified cover photo.", heroCount, archiveImage: imageSrc });
          return;
        }
        let heroState = null;
        if (heroCount === 1) {
          await decodeWithin(hero.evaluate((img) => img.decode().catch(() => {})), "Published article hero");
          heroState = await hero.evaluate((img) => ({
            src: img.currentSrc || img.src,
            complete: img.complete,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
            alt: img.alt || ""
          }));
          const heroMatchesArchive = hasCoverPhoto
            ? sourceKey(heroState.src) === sourceKey(imageSrc)
            : /newsroom-card\.png/i.test(heroState.src);
          if (!heroState.complete || heroState.naturalWidth < 1 || heroState.naturalHeight < 1 || !heroMatchesArchive) {
            allStoryCoverFailures.push({ id: card.id, title: card.title, reason: "Article hero failed to decode or differs from its archive cover/fallback.", archiveImage: imageSrc, hero: heroState });
            return;
          }
          if (!heroState.alt) {
            allStoryAttributionWarnings.push({ id: card.id, title: card.title, warning: "Article hero has no alt text." });
          }
        }
        allStoryCoverChecks.push({ id: card.id, title: card.title, hasCoverPhoto, archiveImage: imageSrc, heroImage: heroState?.src || null });
      } catch (error) {
        allStoryCoverFailures.push({
          id: card.id,
          title: card.title,
          reason: "Story page did not complete the cover audit.",
          error: error.message,
          pageErrors: storyPageErrors
        });
      } finally {
        await coverPage.close();
      }
    }
    const coverAuditWorkers = Array.from({ length: Math.min(2, allPublishedCards.length) }, async () => {
      while (nextCoverAudit < allPublishedCards.length) {
        const card = allPublishedCards[nextCoverAudit++];
        await auditPublishedCard(card);
      }
    });
    await Promise.all(coverAuditWorkers);
    allStoryCoverSummary = {
      archiveStories: allPublishedCards.length,
      storyPagesChecked: allStoryCoverChecks.length,
      storiesWithCoverPhotos: allStoryCoverChecks.filter((x) => x.hasCoverPhoto).length,
      brandedOrLegacyFallbacks: allStoryCoverChecks.filter((x) => !x.hasCoverPhoto).length,
      failures: allStoryCoverFailures,
      attributionWarnings: allStoryAttributionWarnings
    };
    if (allStoryCoverFailures.length) {
      throw new Error("Full published-story cover audit found failures: " + JSON.stringify(allStoryCoverSummary));
    }

    } else {
      console.log("SKIP exhaustive 279-story cover audit on branch preview; the full audit runs against production after merge.");
    }

    const newsletterPage = await browser.newPage();
    captureHttpFailures(newsletterPage, "daily newsletter", httpFailures);
    newsletterPage.on("pageerror", (error) => errors.push(error.message));
    const newsletterResponse = await newsletterPage.goto(
      base + "/newsletter/?smoke=" + Date.now(),
      { waitUntil: "domcontentloaded", timeout: 45000 }
    );
    if (!newsletterResponse?.ok()) {
      throw new Error("Public newsletter page did not open (HTTP " + (newsletterResponse?.status() || "no response") + ").");
    }
    const newsletterImages = newsletterPage.locator("article img.story-cover");
    const newsletterCoverCount = await newsletterImages.count();
    await decodeWithin(newsletterImages.evaluateAll((images) => Promise.all(images.map((img) => Promise.race([img.decode().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 8000))])))), "Newsletter cover images");
    const newsletterCoverFailures = await newsletterImages.evaluateAll((images) => images
      .map((img) => ({ src: img.currentSrc || img.src, complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight }))
      .filter((img) => !img.complete || img.naturalWidth < 1 || img.naturalHeight < 1));
    if (newsletterCoverCount < 1) {
      throw new Error("Public newsletter contains no newsroom cover images.");
    }
    if (newsletterCoverFailures.length) {
      throw new Error("One or more newsletter story covers failed to decode: " + JSON.stringify(newsletterCoverFailures));
    }
    await newsletterPage.close();

    const images = archive.locator(".storycard img.thumb");
    const imageCount = await images.count();
    let loadedImages = 0;
    for (let i = 0; i < Math.min(imageCount, 5); i += 1) {
      const img = images.nth(i);
      await img.scrollIntoViewIfNeeded();
      await decodeWithin(img.evaluate((el) => el.decode().catch(() => {})), "Homepage or archive cover image");
      const ok = await img.evaluate((el) => el.complete && el.naturalWidth > 0);
      if (ok) loadedImages += 1;
    }
    if (imageCount > 0 && loadedImages === 0) throw new Error("No tested archive card image loaded, including its fallback.");

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    captureHttpFailures(mobile, "mobile homepage", httpFailures);
    mobile.on("pageerror", (error) => errors.push(error.message));
    await mobile.goto(base + "/?smoke=mobile-" + Date.now(), { waitUntil: "domcontentloaded", timeout: 45000 });
    await mobile.waitForFunction(() => document.querySelectorAll("#lead-story h3 a").length > 0, null, { timeout: 45000 });
    const mobileMetrics = await mobile.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      leadImageLoading: document.querySelector("#lead-story img")?.getAttribute("loading") || "",
      leadImageFetchPriority: document.querySelector("#lead-story img")?.getAttribute("fetchpriority") || ""
    }));
    if (mobileMetrics.documentWidth > mobileMetrics.viewportWidth) {
      throw new Error("Mobile homepage has horizontal overflow: " + JSON.stringify(mobileMetrics));
    }
    if (mobileMetrics.leadImageLoading !== "eager" || mobileMetrics.leadImageFetchPriority !== "high") {
      throw new Error("Mobile lead story image is not prioritized: " + JSON.stringify(mobileMetrics));
    }

    const mobileArchive = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    captureHttpFailures(mobileArchive, "mobile published archive", httpFailures);
    mobileArchive.on("pageerror", (error) => errors.push(error.message));
    await mobileArchive.goto(base + "/published.html?smoke=mobile-" + Date.now(), { waitUntil: "domcontentloaded", timeout: 45000 });
    await mobileArchive.waitForFunction(() => document.querySelectorAll(".storycard h3 a[href*='story.html?id=']").length > 0, null, { timeout: 45000 });
    const archiveMobileMetrics = await mobileArchive.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      visualViewportWidth: window.visualViewport?.width ?? null,
      visualViewportScale: window.visualViewport?.scale ?? null,
      screenWidth: window.screen.width,
      viewportMeta: document.querySelector('meta[name="viewport"]')?.content || "",
      chipViewport: (() => {
        const container = document.querySelector("#chips");
        if (!container) return null;
        const rect = container.getBoundingClientRect();
        return {
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          clientWidth: container.clientWidth,
          scrollWidth: container.scrollWidth,
          chips: Array.from(container.querySelectorAll(".chip")).map((el) => {
            const chip = el.getBoundingClientRect();
            return { label: el.textContent.trim(), left: Math.round(chip.left), right: Math.round(chip.right) };
          })
        };
      })(),
      wideElements: Array.from(document.querySelectorAll("body *"))
        .map((el) => ({ tag: el.tagName.toLowerCase(), className: String(el.className || "").slice(0, 100), width: Math.round(el.getBoundingClientRect().width), right: Math.round(el.getBoundingClientRect().right) }))
        .filter((el) => el.width > 390 || el.right > 390)
        .slice(0, 8)
    }));
    if (archiveMobileMetrics.viewportWidth !== 390) {
      throw new Error("Mobile published archive did not honour the requested 390px device viewport: " + JSON.stringify(archiveMobileMetrics));
    }
    if (archiveMobileMetrics.documentWidth > 390 || (archiveMobileMetrics.visualViewportWidth !== null && Math.round(archiveMobileMetrics.visualViewportWidth) !== 390)) {
      throw new Error("Mobile published archive has horizontal overflow: " + JSON.stringify(archiveMobileMetrics));
    }
    const chipViewport = archiveMobileMetrics.chipViewport;
    if (!chipViewport || chipViewport.scrollWidth > chipViewport.clientWidth + 1 ||
        chipViewport.chips.some((chip) => chip.left < chipViewport.left - 1 || chip.right > chipViewport.right + 1)) {
      throw new Error("Mobile published archive topic filters extend beyond their visible row: " + JSON.stringify(chipViewport));
    }

    await Promise.all([page.close(), archive.close(), mobile.close(), mobileArchive.close()]);
    if (errors.length) throw new Error("Browser JavaScript errors: " + errors.join(" | "));
    console.log(JSON.stringify({ cloudflareHomepage: response.status(), editorialRoutes: routeChecks, homepageStoryCards: homeLinks, KNAReportingLinks: reportingCount, globalHeadlineLinks: globalHeadlineCount, globalHeadlineSources: globalOutletCount, archiveStoryCards: archiveCount, recentCoverChecks, allStoryCoverSummary, testedImages: Math.min(imageCount, 5), loadedImages, mobileHomepage: mobileMetrics, mobileArchive: archiveMobileMetrics, firstStoryHref: href, openedStoryTitle: storyTitle, storyBodyCharacters: storyBody.length, javascriptErrors: errors.length, consoleErrors, newsletterCoverCount, newsletterCoverFailures: newsletterCoverFailures.length, httpFailureCount: httpFailures.length, httpFailures }, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
