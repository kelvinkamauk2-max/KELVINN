import { chromium } from "playwright";

const base = (process.env.SITE_URL || "http://127.0.0.1:8765").replace(/\/$/, "");
const routes = [
  "/", "/newsroom.html", "/newsroom-next.html", "/published.html", "/story.html", "/search.html",
  "/login.html", "/members.html", "/members-admin.html", "/account.html",
  "/profile.html", "/profile-view.html", "/community.html", "/following.html",
  "/messages.html", "/notifications.html", "/saved.html", "/mind-games.html",
  "/join.html", "/desk.html", "/dashboard.html", "/board.html", "/growth.html",
  "/admin.html", "/revenue.html", "/news-bots.html", "/newsletter-campaigns.html",
  "/write.html", "/advertise.html", "/help.html", "/policies.html", "/work.html",
  "/contributor.html", "/newsletter.html", "/reader.html", "/security.html", "/pending.html",
  "/portfolio.html", "/masthead.html", "/newsletter/"
];
const widths = [320, 360, 390, 430, 768, 1024, 1280, 1440];
const keyboardRoutes = new Set([
  "/", "/admin.html", "/dashboard.html", "/newsroom.html", "/newsroom-next.html", "/published.html",
  "/story.html", "/login.html", "/board.html", "/growth.html",
  "/search.html", "/members.html", "/members-admin.html", "/account.html", "/profile.html", "/profile-view.html",
  "/community.html", "/following.html", "/messages.html", "/notifications.html", "/saved.html", "/revenue.html", "/newsletter-campaigns.html", "/mind-games.html", "/join.html",
  "/desk.html", "/news-bots.html", "/write.html", "/advertise.html", "/help.html", "/policies.html",
  "/contributor.html", "/newsletter.html", "/reader.html", "/security.html", "/pending.html",
  "/portfolio.html", "/masthead.html", "/newsletter/"
]);

async function main() {
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const results = [];
  try {
    for (const route of routes) {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: false,
        hasTouch: true
      });
      const page = await context.newPage();
      await page.route("**/*", (request) => {
        const target = new URL(request.request().url());
        if (target.origin === new URL(base).origin) return request.continue();
        return request.abort();
      });

      const response = await page.goto(base + route, {
        waitUntil: "domcontentloaded",
        timeout: 30000
      });
      if (!response?.ok()) {
        failures.push(route + ": expected HTTP 200, received " + (response?.status() ?? "no response"));
        await context.close();
        continue;
      }

      // Some static routes can resolve their response before the browser exposes
      // document.body at DOMContentLoaded. Wait for the parsed body before measuring.
      await page.waitForFunction(() => document.body !== null, { timeout: 5000 });

      for (const width of widths) {
        await page.setViewportSize({ width, height: width <= 768 ? 844 : 900 });
        await page.waitForTimeout(40);
        const metrics = await page.evaluate(() => {
          const root = document.documentElement;
          const viewportWidth = window.innerWidth;
          const body = document.body;
          const overflowElements = Array.from((body || root).querySelectorAll("*"))
            .filter((element) => {
              const style = getComputedStyle(element);
              const rect = element.getBoundingClientRect();
              return style.display !== "none" && style.visibility !== "hidden" &&
                rect.width > 0 && rect.right > viewportWidth + 1;
            })
            .slice(0, 10)
            .map((element) => {
              const rect = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              return {
                tag: element.tagName.toLowerCase(),
                id: element.id || "",
                className: String(element.className || "").toString().slice(0, 90),
                right: Math.round(rect.right),
                width: Math.round(rect.width),
                overflowX: style.overflowX,
                position: style.position
              };
            });
          const offenders = Array.from((body || root).querySelectorAll("*"))
            .filter((element) => {
              const style = getComputedStyle(element);
              const rect = element.getBoundingClientRect();
              return style.display !== "none" &&
                style.visibility !== "hidden" &&
                rect.width > 0 &&
                rect.right > viewportWidth + 1 &&
                !["hidden", "clip", "auto", "scroll"].includes(style.overflowX);
            })
            .slice(0, 5)
            .map((element) => {
              const rect = element.getBoundingClientRect();
              const parent = element.parentElement;
              const grandparent = parent?.parentElement;
              return {
                tag: element.tagName.toLowerCase(),
                id: element.id || "",
                className: String(element.className || "").toString().slice(0, 90),
                text: (element.textContent || "").trim().slice(0, 70),
                href: element.getAttribute("href") || "",
                parentTag: parent?.tagName.toLowerCase() || "",
                parentClass: String(parent?.className || "").toString().slice(0, 90),
                grandparentClass: String(grandparent?.className || "").toString().slice(0, 90),
                left: Math.round(rect.left),
                right: Math.round(rect.right),
                width: Math.round(rect.width)
              };
            });
          const scrollCandidates = Array.from((body || root).querySelectorAll("*"))
            .filter((element) => {
              const style = getComputedStyle(element);
              return style.display !== "none" && style.visibility !== "hidden" &&
                element.scrollWidth > element.clientWidth + 1;
            })
            .sort((a, b) => (b.scrollWidth - b.clientWidth) - (a.scrollWidth - a.clientWidth))
            .slice(0, 12)
            .map((element) => {
              const rect = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              return {
                tag: element.tagName.toLowerCase(),
                id: element.id || "",
                className: String(element.className || "").toString().slice(0, 100),
                scrollWidth: element.scrollWidth,
                clientWidth: element.clientWidth,
                left: Math.round(rect.left),
                right: Math.round(rect.right),
                width: Math.round(rect.width),
                overflowX: style.overflowX,
                position: style.position
              };
            });
          const pseudoCandidates = Array.from((body || root).querySelectorAll("*"))
            .flatMap((element) => ["::before", "::after"].map((pseudo) => {
              const style = getComputedStyle(element, pseudo);
              const rect = element.getBoundingClientRect();
              const width = parseFloat(style.width) || 0;
              const left = rect.left + (parseFloat(style.left) || 0);
              const right = left + width;
              return {
                pseudo,
                tag: element.tagName.toLowerCase(),
                id: element.id || "",
                className: String(element.className || "").toString().slice(0, 80),
                content: style.content,
                position: style.position,
                left: Math.round(left),
                right: Math.round(right),
                width: Math.round(width)
              };
            }))
            .filter((item) => item.content !== "none" && item.content !== "normal" &&
              item.width > 0 && (item.left < -1 || item.right > viewportWidth + 1))
            .slice(0, 12);
          return {
            viewportWidth,
            scrollCandidates,
            pseudoCandidates,
            documentWidth: root.scrollWidth,
            bodyWidth: body?.scrollWidth ?? root.scrollWidth,
            bodyRect: body ? { width: Math.round(body.getBoundingClientRect().width), right: Math.round(body.getBoundingClientRect().right), minWidth: getComputedStyle(body).minWidth, widthStyle: getComputedStyle(body).width } : null,
            rootRect: { width: Math.round(root.getBoundingClientRect().width), right: Math.round(root.getBoundingClientRect().right), minWidth: getComputedStyle(root).minWidth, widthStyle: getComputedStyle(root).width },
            visualViewportWidth: window.visualViewport ? Math.round(window.visualViewport.width) : null,
            offenders,
            overflowElements
          };
        });

        if (metrics.viewportWidth !== width) {
          failures.push(route + " at " + width + "px: viewport measured " + metrics.viewportWidth + "px");
        }
        if (metrics.documentWidth > width + 1 || metrics.bodyWidth > width + 1) {
          failures.push(route + " at " + width + "px: horizontal overflow " + JSON.stringify(metrics));
        }
        results.push({ route, width, documentWidth: metrics.documentWidth, bodyWidth: metrics.bodyWidth });
      }

      if (route === "/") {
        await page.waitForTimeout(300);
        const themeToggle = page.locator("#theme-toggle");
        if (await themeToggle.count() !== 1) {
          failures.push("/: expected one theme toggle");
        } else {
          const before = await themeToggle.getAttribute("aria-pressed");
          await themeToggle.click();
          const toggled = await themeToggle.getAttribute("aria-pressed");
          if (toggled === before) failures.push("/: homepage theme toggle did not update its accessible state");
          await themeToggle.click();
          if (await themeToggle.getAttribute("aria-pressed") !== before) failures.push("/: homepage theme toggle did not restore its original state");
        }
        const menu = page.locator(".it-menu");
        if (await menu.count() !== 1) {
          failures.push("/: expected one compact site menu");
        } else {
          await menu.locator('summary[aria-label="Open site menu"]').click();
          if (!(await page.locator(".it-menu-panel").isVisible())) failures.push("/: compact menu did not open");
          if (await page.locator('.it-menu-panel a[href="newsroom.html"]').count() === 0) failures.push("/: menu is missing newsroom navigation");
        }
        if (await page.locator('.it-header-tools a.it-search-link[href="search.html"]').count() !== 1) {
          failures.push("/: search icon is missing beside the brand");
        }
        const headerOrder = await page.evaluate(() => {
          const header = document.querySelector("header.masthead");
          const main = document.querySelector("main");
          return !!header && header.nextElementSibling === main &&
            main?.firstElementChild === document.querySelector("#latest");
        });
        if (!headerOrder) failures.push("/: regular Top Story feed must lead the homepage immediately after the masthead");
        if (await page.locator("#founder-birthday-top-story").count()) failures.push("/: expired Founder’s Birthday feature is still on the homepage");
        if (await page.locator(".it-category-strip, .it-home-actions").count()) failures.push("/: redundant category or quick-action row remains");
        if ((await themeToggle.textContent()).trim()) failures.push("/: dark-mode control must be icon-only");
        const globeLoaded = await page.locator(".home-kingfisher-globe").evaluate((img) => img.complete && img.naturalWidth > 0);
        if (!globeLoaded) failures.push("/: Kingfisher Globe artwork did not load");
        const tickerMotion = await page.locator("#tick-track").evaluate((el) => getComputedStyle(el).animationName);
        if (tickerMotion !== "none") failures.push("/: Breaking News headline must not auto-scroll");
        const tickerCount = await page.locator("#tick-track .tick-item").count();
        if (tickerCount > 1) failures.push("/: Breaking News must show only one readable headline");
        if (await page.locator(".it-menu[open]").count()) await menu.locator('summary[aria-label="Open site menu"]').click();
        for (const href of ["login.html","members.html","published.html","following.html","community.html","newsletter.html"]) {
          if (await page.locator('a[href="' + href + '"]').count() === 0) failures.push("/: missing account/editorial navigation link " + href);
        }
        const subscribeInput = page.locator('#subscribe form[data-subscribe] input[type="email"]');
        const subscribeButton = page.locator('#subscribe form[data-subscribe] button[type="submit"]');
        if (await subscribeInput.count() !== 1 || await subscribeButton.count() !== 1) {
          failures.push("/: newsletter signup controls are missing");
        } else {
          await subscribeInput.fill("not-an-email");
          await subscribeButton.click();
          const message = await page.locator('#subscribe [data-sub-status]').textContent();
          if (!message?.includes("doesn't look right")) failures.push("/: newsletter invalid-email feedback did not appear");
        }
        const hiddenTickerLinks = page.locator('#hero-ticker [aria-hidden="true"] a');
        const hiddenTickerCount = await hiddenTickerLinks.count();
        if (hiddenTickerCount) {
          const focusableHiddenLinks = await page.locator('#hero-ticker [aria-hidden="true"] a:not([tabindex="-1"])').count();
          if (focusableHiddenLinks) failures.push("/: decorative ticker copy contains " + focusableHiddenLinks + " keyboard-focusable link(s)");
        }
      }

      if (keyboardRoutes.has(route)) {
        // Use a fresh tab on the homepage because its read-only interaction smoke
        // checks intentionally click controls before the first-tab accessibility test.
        let keyboardPage = page;
        if (route === "/") {
          keyboardPage = await context.newPage();
          await keyboardPage.route("**/*", (request) => {
            const target = new URL(request.request().url());
            if (target.origin === new URL(base).origin) return request.continue();
            return request.abort();
          });
          await keyboardPage.goto(base + route, { waitUntil: "domcontentloaded", timeout: 30000 });
        }
        const skip = keyboardPage.locator("a.skip");
        if (await skip.count() !== 1) {
          failures.push(route + ": expected exactly one skip link");
        } else {
          const href = await skip.getAttribute("href");
          const targetExists = href?.startsWith("#")
            ? await keyboardPage.locator(href).count() > 0
            : false;
          if (!targetExists) failures.push(route + ": skip link target is missing (" + href + ")");
          await keyboardPage.keyboard.press("Tab");
          const firstFocusIsSkip = await keyboardPage.evaluate(() =>
            document.activeElement?.matches("a.skip") === true
          );
          const visible = await skip.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.top >= 0;
          });
          if (!firstFocusIsSkip || !visible) {
            failures.push(route + ": skip link is not the first visible keyboard stop");
          }
        }
      }

      await context.close();
    }
  } finally {
    await browser.close();
  }

  const summary = {
    pages: routes.length,
    viewportWidths: widths,
    layoutChecks: results.length,
    keyboardSkipLinkPages: keyboardRoutes.size,
    failures
  };
  console.log(JSON.stringify(summary, null, 2));
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
