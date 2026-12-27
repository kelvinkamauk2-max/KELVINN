"use strict";

import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const baseUrl = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/+$/, "");

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors = [];
  const authRequests = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  // Deterministic Turnstile harness: GitHub runners cannot reliably resolve
  // Cloudflare's interactive challenge host. This tests client token handling,
  // not Cloudflare's production challenge or Supabase's server-side secret.
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: "window.turnstile = {" +
        "render: function (element, options) { if (options && typeof options.callback === 'function') options.callback('ironTeal-test-token'); return 'ironTeal-test-widget'; }," +
        "getResponse: function () { return 'ironTeal-test-token'; }," +
        "reset: function () {}" +
      "};"
    });
  });

  await page.route(/\/auth\/v1\/token\?grant_type=password$/, async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    authRequests.push(request.postDataJSON() || {});
    // Keep the request in flight long enough for the second click to overlap.
    await new Promise((resolve) => setTimeout(resolve, 500));
    return route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" })
    });
  });

  const localRoot = process.cwd();
  await page.route(baseUrl + "/**", async (route) => {
    const pathname = decodeURIComponent(new URL(route.request().url()).pathname);
    const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    let filePath = path.resolve(localRoot, relative);
    if (!filePath.startsWith(localRoot + path.sep)) return route.abort();
    try {
      const stat = fs.statSync(filePath);
      if (stat.isDirectory()) filePath = path.join(filePath, "index.html");
      if (!fs.existsSync(filePath)) return route.continue();
      return route.fulfill({ path: filePath });
    } catch {
      return route.continue();
    }
  });

  try {
    const response = await page.goto(baseUrl + "/login.html?turnstile-e2e=mocked", {
      waitUntil: "domcontentloaded",
      timeout: 45000
    });
    if (!response || !response.ok()) throw new Error("Login page did not load.");
    await page.locator("#login-form").waitFor({ state: "visible", timeout: 15000 });
    await page.waitForFunction(() => window.Captcha && window.Captcha.enabled() &&
      window.Captcha.token("turnstile") === "ironTeal-test-token", null, { timeout: 15000 });

    await page.locator('#login-form input[name="email"]').fill("iron-teal-e2e@example.invalid");
    await page.locator("#login-password").fill("Never-valid-test-password");

    await page.evaluate(() => {
      window.__ironTealOriginalCaptchaToken = window.Captcha.token;
      window.Captcha.token = function () { return ""; };
    });
    await page.locator('#login-form button[type="submit"]').click();
    await page.waitForFunction(() => /Please complete the Cloudflare human check|Cloudflare's human check did not load/.test(
      document.querySelector("#login-status")?.textContent || ""
    ), null, { timeout: 10000 });
    if (authRequests.length !== 0) throw new Error("Login called Supabase without a Turnstile token.");

    await page.evaluate(() => {
      window.Captcha.token = window.__ironTealOriginalCaptchaToken;
      delete window.__ironTealOriginalCaptchaToken;
    });
    await page.locator('#login-form button[type="submit"]').click({ clickCount: 2, delay: 30 });
    await page.waitForFunction(() => (document.querySelector("#login-status")?.textContent || "").includes("Could not sign in:"), null, { timeout: 15000 });

    if (authRequests.length !== 1) throw new Error("Expected exactly one auth request for a double-click; got " + authRequests.length + ".");
    if (!JSON.stringify(authRequests[0]).includes("ironTeal-test-token")) {
      throw new Error("The Turnstile test token was not forwarded in the Supabase auth payload.");
    }
    if (pageErrors.length) throw new Error("Browser JavaScript errors: " + pageErrors.join(" | "));

    console.log(JSON.stringify({
      loginPage: response.status(),
      turnstileHarnessRendered: true,
      missingTokenBlockedBeforeAuth: true,
      tokenForwardedToAuthRequest: true,
      duplicateSubmitGuard: "one auth request for a double-click",
      authHarnessResponse: "invalid_credentials (expected synthetic account rejection)",
      productionTurnstileVerification: "requires separate live browser verification",
      browserErrors: 0
    }, null, 2));
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
