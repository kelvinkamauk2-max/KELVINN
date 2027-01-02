import { chromium } from "playwright";

const base = process.env.SITE_URL || "http://127.0.0.1:8765";
const widths = [320, 360, 390, 430, 768, 1024, 1280, 1440];

async function main() {
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const results = [];
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(base + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForSelector("header.masthead.it-home-header");
    await page.waitForSelector(".it-brand-row .it-header-globe img");

    for (const width of widths) {
      await page.setViewportSize({ width, height: width <= 768 ? 844 : 900 });
      await page.waitForTimeout(60);
      const metrics = await page.evaluate(() => {
        const header = document.querySelector("header.masthead.it-home-header");
        const selectors = [
          ".topbar",
          ".topbar-in",
          ".it-brand-row",
          ".it-brand-lockup",
          ".it-header-globe",
          ".it-header-tools"
        ];
        const boxes = selectors.map((selector) => {
          const element = header.querySelector(selector);
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            selector,
            display: style.display,
            left: Math.round(rect.left),
            right: Math.round(rect.right),
            width: Math.round(rect.width),
            visible: style.display !== "none" && style.visibility !== "hidden" && rect.width > 0
          };
        });
        return {
          viewport: window.innerWidth,
          headerLeft: Math.round(header.getBoundingClientRect().left),
          headerRight: Math.round(header.getBoundingClientRect().right),
          headerWidth: Math.round(header.getBoundingClientRect().width),
          headerClientWidth: header.clientWidth,
          headerScrollWidth: header.scrollWidth,
          boxes
        };
      });
      const outOfBounds = metrics.boxes.filter((box) =>
        box.visible && (box.left < -1 || box.right > width + 1)
      );
      if (metrics.headerLeft < -1 || metrics.headerRight > width + 1 ||
          metrics.headerScrollWidth > metrics.headerClientWidth + 1 || outOfBounds.length) {
        failures.push(width + "px header overflow: " + JSON.stringify({ ...metrics, outOfBounds }));
      }

      const ribbon = await page.evaluate(() => {
        const container = document.querySelector(".home-desk-ribbon-inner");
        if (!container) return null;
        const links = Array.from(container.querySelectorAll("a")).map((link) => {
          const rect = link.getBoundingClientRect();
          return { href: link.getAttribute("href"), left: Math.round(rect.left), right: Math.round(rect.right) };
        });
        return {
          flexWrap: getComputedStyle(container).flexWrap,
          left: Math.round(container.getBoundingClientRect().left),
          right: Math.round(container.getBoundingClientRect().right),
          links
        };
      });
      if (!ribbon || ribbon.left < -1 || ribbon.right > width + 1 ||
          ribbon.links.some((link) => link.left < -1 || link.right > width + 1)) {
        failures.push(width + "px desk ribbon content outside viewport: " + JSON.stringify(ribbon));
      }
      if (width <= 600 && ribbon?.flexWrap !== "wrap") {
        failures.push(width + "px desk ribbon should wrap on narrow screens: " + JSON.stringify(ribbon));
      }

      const menu = page.locator(".it-menu");
      await menu.locator('summary[aria-label="Open site menu"]').click();
      const panel = await page.locator(".it-menu-panel").boundingBox();
      if (!panel || panel.x < -1 || panel.x + panel.width > width + 1) {
        failures.push(width + "px menu panel outside viewport: " + JSON.stringify(panel));
      }
      await menu.locator('summary[aria-label="Open site menu"]').click();

      const globe = await page.locator(".it-header-globe").boundingBox();
      const brand = await page.locator(".it-brand-lockup").boundingBox();
      const tools = await page.locator(".it-header-tools").boundingBox();
      if (!globe || !brand || !tools || globe.width <= 0 || brand.width <= 0 || tools.width <= 0) {
        failures.push(width + "px header is missing a visible brand, globe or utility control");
      }
      results.push({ width, headerScrollWidth: metrics.headerScrollWidth, menuPanelWidth: panel?.width ?? null });
    }
  } finally {
    await browser.close();
  }

  console.log(JSON.stringify({ page: "/", viewportWidths: widths, results, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
