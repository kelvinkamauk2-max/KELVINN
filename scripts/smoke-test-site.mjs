import { chromium } from "playwright";

const base = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/$/, "");
const expectedMarker = "og/newsroom-card.png";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
    const protectedRoutes = ["/login.html", "/members.html", "/admin.html", "/dashboard.html", "/board.html", "/growth.html", "/messages.html", "/research-copilot.html", "/editorial-sources.html"];
    const routeChecks = [];
    for (const route of protectedRoutes) {
      const check = await browser.newPage();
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
      routeChecks.push({ route, status: routeResponse.status(), title: routeTitle });
      await check.close();
    }

    // Public-facing pages are checked as well as the protected HTML shells.
    // This catches missing routes without attempting to sign in or mutate data.
    const publicRoutes = ["/newsroom.html", "/newsroom-next.html", "/work.html", "/write.html", "/help.html", "/policies.html", "/advertise.html", "/media-kit.html"];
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
    await storyPage.waitForFunction(() => {
      const headline = document.querySelector("article h1")?.textContent?.trim() || "";
      const status = document.querySelector("#story-status")?.textContent?.trim() || "";
      return headline.length > 0 || /awaiting its human source-privacy review/i.test(status);
    }, null, { timeout: 30000 });
    const storyTitle = (await storyPage.locator("article h1").first().textContent().catch(() => "") || "").trim();
    const storyBody = (await storyPage.locator(".storybody").innerText().catch(() => "")).trim();
    const storyStatus = (await storyPage.locator("#story-status").innerText().catch(() => "")).trim();
    if (!storyTitle && !/awaiting its human source-privacy review/i.test(storyStatus)) {
      throw new Error("Published story route rendered neither a headline nor the safe review-pending message: " + storyUrl);
    }
    if (storyBody.length > 0 && storyBody.length < 200) {
      throw new Error("Published story route rendered an unexpectedly truncated approved article body: " + storyUrl);
    }
    if (storyBody.length === 0 && !/awaiting its human source-privacy review/i.test(storyStatus)) {
      throw new Error("Unreviewed published story did not show the safe review-pending message: " + storyUrl);
    }
    if (/full text will be archived here shortly/i.test(storyBody)) {
      throw new Error("Published story route rendered a placeholder instead of approved article content: " + storyUrl);
    }

    // Exercise the new reviewed-only reader mode without changing the normal
    // story route. Unreviewed stories must show a safe holding message and no
    // working-copy article body; reviewed stories may render the approved body.
    const safeReader = await browser.newPage();
    const safeReaderErrors = [];
    const safeReaderConsoleErrors = [];
    captureHttpFailures(safeReader, "reviewed-only story preview", httpFailures);
    safeReader.on("pageerror", (error) => safeReaderErrors.push(error.message));
    safeReader.on("console", (message) => {
      if (message.type() === "error") safeReaderConsoleErrors.push(message.text().slice(0, 500));
    });
    const safeUrl = storyUrl + (storyUrl.includes("?") ? "&" : "?") + "sourcePrivacyPreview=1";
    const safeResponse = await safeReader.goto(safeUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!safeResponse?.ok()) {
      throw new Error("Reviewed-only story preview did not open (HTTP " + (safeResponse?.status() || "no response") + ").");
    }
    try {
      await safeReader.waitForFunction(() => {
        const status = document.querySelector("#story-status");
        return status && (status.hidden ||
          (status.textContent.trim().length > 0 && !/^Loading the story/i.test(status.textContent.trim())));
      }, null, { timeout: 30000 });
    } catch (error) {
      const pendingStatus = (await safeReader.locator("#story-status").textContent().catch(() => "" ) || "").trim();
      throw new Error(
        "Reviewed-only story preview did not finish loading; status=" + JSON.stringify(pendingStatus) +
        "; pageErrors=" + JSON.stringify(safeReaderErrors) +
        "; consoleErrors=" + JSON.stringify(safeReaderConsoleErrors) +
        "; httpFailures=" + JSON.stringify(httpFailures.filter((item) => item.page === "reviewed-only story preview")) +
        "; cause=" + error.message
      );
    }
    const safeStatus = (await safeReader.locator("#story-status").textContent().catch(() => "") || "").trim();
    const safeBodyCount = await safeReader.locator(".storybody").count();
    if (/endpoint is unavailable/i.test(safeStatus)) {
      throw new Error("Reviewed-only story RPC failed: " + safeStatus);
    }
    if (/(?:has not completed|is awaiting) its human source-privacy review/i.test(safeStatus) && safeBodyCount !== 0) {
      throw new Error("Unreviewed story exposed a working-copy body in reviewed-only reader mode.");
    }
    if (!/(?:has not completed|is awaiting) its human source-privacy review/i.test(safeStatus) && safeBodyCount === 0) {
      throw new Error("Reviewed-only reader rendered neither an approved body nor a safe pending-review message (status: " + safeStatus + ").");
    }
    await safeReader.close();
    await storyPage.close();

    // Verify the specifically repaired health-story cover in a real browser.
    // The database field and HTML src are not enough: require decoded image pixels.
    const healthStoryId = "653a235d-0006-4dea-970b-ffd5d0828251";
    const healthPage = await browser.newPage();
    captureHttpFailures(healthPage, "repaired health story", httpFailures);
    const healthResponse = await healthPage.goto(
      base + "/stories/" + healthStoryId + "?smoke=" + Date.now(),
      { waitUntil: "domcontentloaded", timeout: 45000 }
    );
    if (!healthResponse?.ok()) {
      throw new Error("Repaired health story did not open (HTTP " + (healthResponse?.status() || "no response") + ").");
    }
    const healthCanonical = await healthPage.locator('link[rel="canonical"]').getAttribute("href");
    // Preview pages must retain the production canonical origin for SEO.
    if (healthCanonical !== "https://ironteal.pages.dev/stories/" + healthStoryId) {
      throw new Error("Repaired health story has an inconsistent production canonical URL: " + healthCanonical);
    }
    const healthHero = healthPage.locator("article img.hero");
    if (await healthHero.count() !== 1) throw new Error("Repaired health story is missing its hero cover.");
    await healthHero.evaluate((img) => img.decode().catch(() => {}));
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
    console.log(JSON.stringify({ cloudflareHomepage: response.status(), editorialRoutes: routeChecks, homepageStoryCards: homeLinks, KNAReportingLinks: reportingCount, globalHeadlineLinks: globalHeadlineCount, globalHeadlineSources: globalOutletCount, archiveStoryCards: archiveCount, testedImages: Math.min(imageCount, 5), loadedImages, mobileHomepage: mobileMetrics, mobileArchive: archiveMobileMetrics, firstStoryHref: href, openedStoryTitle: storyTitle, storyBodyCharacters: storyBody.length, javascriptErrors: errors.length, consoleErrors, httpFailureCount: httpFailures.length, httpFailures }, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
