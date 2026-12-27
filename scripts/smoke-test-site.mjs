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

    // Ensure Cloudflare Pages serves the sign-in and protected editorial HTML
    // routes. Authentication remains enforced by each page's Supabase role gate.
    const protectedRoutes = ["/login.html", "/admin.html", "/dashboard.html", "/board.html", "/growth.html", "/messages.html"];
    const routeChecks = [];
    for (const route of protectedRoutes) {
      const check = await browser.newPage();
      check.on("pageerror", (error) => errors.push(route + ": " + error.message));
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
            await check.locator("#login-password").count() !== 1 ||
            await check.locator("#turnstile").count() !== 1) {
          throw new Error("Login form or Turnstile container is missing.");
        }
        const captchaReady = await check.evaluate(() =>
          Boolean(window.Captcha && typeof window.Captcha.render === "function" &&
            typeof window.Captcha.enabled === "function" && window.Captcha.enabled())
        );
        if (!captchaReady) throw new Error("Login page did not initialise the configured Turnstile helper.");
      }
      routeChecks.push({ route, status: routeResponse.status(), title: routeTitle });
      await check.close();
    }

    // Public-facing pages are checked as well as the protected HTML shells.
    // This catches missing routes without attempting to sign in or mutate data.
    const publicRoutes = ["/newsroom.html", "/work.html", "/write.html", "/help.html", "/policies.html", "/advertise.html", "/media-kit.html", "/masthead.html", "/newsletter.html", "/newsletter/"];
    for (const route of publicRoutes) {
      const check = await browser.newPage();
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

      if (route === "/advertise.html") {
        const orderForm = check.locator("#ad-form");
        const paymentForm = check.locator("#payment-submit-form");
        if (await orderForm.count() !== 1) throw new Error("Advertiser order form is missing or duplicated.");
        if (await paymentForm.count() !== 1) throw new Error("Advertiser payment-reference form is missing or duplicated.");
        for (const field of ["transaction_reference", "payment_method", "payer_phone"]) {
          if (await paymentForm.locator('[name="' + field + '"]').count() !== 1) {
            throw new Error("Advertiser payment-reference field is missing: " + field);
          }
        }
        const priceText = await check.locator("#ad-packages").innerText();
        if (!/USD 50 per story/.test(priceText) || !/USD 80 per edition/.test(priceText) || !/USD 150 per week/.test(priceText)) {
          throw new Error("Advertiser page did not display the current database prices: " + priceText);
        }
        await check.locator("#ad-done").evaluate((el) => { el.hidden = false; });
        await paymentForm.locator('button[type="submit"]').click();
        const paymentValidation = await check.locator("#payment-submit-status").innerText();
        if (!/Enter a valid transaction reference/.test(paymentValidation)) {
          throw new Error("Advertiser payment-reference form did not validate safely without creating an order: " + paymentValidation);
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

    // Verify the static publishing artifacts Cloudflare must serve alongside the HTML pages.
    const staticArtifacts = [
      { path: "/robots.txt", type: "text" },
      { path: "/sitemap.xml", type: "xml" },
      { path: "/feed.xml", type: "xml" },
      { path: "/news.json", type: "json" },
      { path: "/covers.json", type: "json" }
    ];
    for (const artifact of staticArtifacts) {
      const artifactResponse = await page.request.get(base + artifact.path);
      if (!artifactResponse.ok()) {
        throw new Error("Cloudflare Pages did not serve " + artifact.path + " (HTTP " + artifactResponse.status() + ").");
      }
      const body = await artifactResponse.text();
      if (artifact.type === "json") {
        try { JSON.parse(body); } catch { throw new Error("Invalid JSON publishing artifact: " + artifact.path); }
      } else if (artifact.type === "xml") {
        if (!/<\?xml|<rss|<urlset/.test(body) || /<parsererror/i.test(body)) {
          throw new Error("Invalid XML publishing artifact: " + artifact.path);
        }
      }
      if (artifact.path === "/robots.txt" && !body.includes("/sitemap.xml")) {
        throw new Error("robots.txt does not point crawlers to the sitemap.");
      }
      if (artifact.path === "/sitemap.xml" && !body.includes("https://ironteal.pages.dev/published.html")) {
        throw new Error("sitemap.xml is missing the published archive.");
      }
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

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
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
    console.log(JSON.stringify({ cloudflareHomepage: response.status(), editorialRoutes: routeChecks, staticArtifacts: staticArtifacts.map((artifact) => artifact.path), homepageStoryCards: homeLinks, KNAReportingLinks: reportingCount, globalHeadlineLinks: globalHeadlineCount, globalHeadlineSources: globalOutletCount, archiveStoryCards: archiveCount, testedImages: Math.min(imageCount, 5), loadedImages, mobileHomepage: mobileMetrics, mobileArchive: archiveMobileMetrics, firstStoryHref: href, openedStoryTitle: storyTitle, storyBodyCharacters: storyBody.length, javascriptErrors: errors.length }, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
