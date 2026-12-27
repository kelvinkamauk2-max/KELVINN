"use strict";

import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const base = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/+$/, "");
const runId = String(process.env.GITHUB_RUN_ID || "local").replace(/[^a-zA-Z0-9-]/g, "");
const attempt = String(process.env.GITHUB_RUN_ATTEMPT || "1").replace(/[^a-zA-Z0-9-]/g, "");
const testEmail = "ironteal-turnstile-e2e-" + runId + "-" + attempt + "@example.invalid";
const testPassword = "NeverValid-IronTeal-E2E-" + runId + "-" + attempt;

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const pageErrors = [];
  const authResponses = [];
  const turnstileNetwork = [];
  const consoleErrors = [];

  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("requestfailed", (request) => {
    if (request.url().includes("challenges.cloudflare.com")) {
      turnstileNetwork.push({ kind: "requestfailed", url: request.url(), error: request.failure()?.errorText || "" });
    }
  });
  page.on("response", (response) => {
    if (response.url().includes("challenges.cloudflare.com")) {
      turnstileNetwork.push({ kind: "response", url: response.url(), status: response.status() });
    }
  });
  page.on("response", async (response) => {
    if (!response.url().includes("/auth/v1/token") || response.request().method() !== "POST") return;
    let body = {};
    try { body = await response.json(); } catch {}
    authResponses.push({ status: response.status(), error: body.error, error_code: body.error_code, message: body.msg || body.message });
  });

  // Serve the checked-out branch's static site files at the production hostname.
  // This preserves the allow-listed Turnstile hostname while testing the exact
  // login.html/captcha.js changes from this commit, without deploying a preview.
  const localRoot = process.cwd();
  await page.route(base + "/**", async (route) => {
    const pathname = decodeURIComponent(new URL(route.request().url()).pathname);
    const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    let filePath = path.resolve(localRoot, relative);
    if (!filePath.startsWith(localRoot + path.sep)) {
      await route.abort();
      return;
    }
    try {
      const stat = fs.statSync(filePath);
      if (stat.isDirectory()) filePath = path.join(filePath, "index.html");
      if (!fs.existsSync(filePath)) {
        await route.continue();
        return;
      }
      await route.fulfill({ path: filePath });
    } catch {
      await route.continue();
    }
  });

  try {
    const response = await page.goto(base + "/login.html?turnstile-e2e=" + encodeURIComponent(runId + "-" + attempt), {
      waitUntil: "domcontentloaded",
      timeout: 45000
    });
    if (!response || !response.ok()) throw new Error("Login page did not load (HTTP " + (response && response.status()) + ").");

    await page.locator("#login-form").waitFor({ state: "visible", timeout: 15000 });
    await page.waitForFunction(() =>
      window.Captcha && window.Captcha.enabled() &&
      window.turnstile && typeof window.turnstile.render === "function",
      null,
      { timeout: 30000 }
    );

    await page.waitForFunction(() => {
      const widget = document.getElementById("turnstile");
      const frames = Array.from(document.querySelectorAll("iframe"));
      return window.Captcha.failed("turnstile") ||
        frames.some((frame) => (frame.src || "").includes("challenges.cloudflare.com")) ||
        (widget && /verification could not|could not start/i.test(widget.textContent || ""));
    }, null, { timeout: 30000 }).catch(() => null);

    const widgetState = await page.evaluate(() => {
      const widget = document.getElementById("turnstile");
      const frames = Array.from(document.querySelectorAll("iframe")).map((frame) => ({
        src: frame.src || "",
        title: frame.title || ""
      }));
      const allElements = Array.from(document.querySelectorAll("*"));
      const shadowFrames = allElements.flatMap((element) =>
        element.shadowRoot ? Array.from(element.shadowRoot.querySelectorAll("iframe")).map((frame) => ({
          src: frame.src || "",
          title: frame.title || ""
        })) : []
      );
      const rect = widget ? widget.getBoundingClientRect() : null;
      const style = widget ? getComputedStyle(widget) : null;
      return {
        apiReady: Boolean(window.turnstile && typeof window.turnstile.render === "function"),
        enabled: window.Captcha.enabled(),
        failed: window.Captcha.failed("turnstile"),
        tokenAvailable: Boolean(window.Captcha.token("turnstile")),
        widgetText: widget ? widget.textContent : "missing",
        widgetHtml: widget ? widget.innerHTML.slice(0, 1200) : "missing",
        widgetBounds: rect ? { width: rect.width, height: rect.height, display: style.display, visibility: style.visibility } : null,
        iframeCount: frames.length,
        challengeFrames: frames.filter((frame) => frame.src.includes("challenges.cloudflare.com")),
        shadowFrames
      };
    });
    if (widgetState.failed || !widgetState.challengeFrames.length) {
      throw new Error("Turnstile widget did not render a verifiable challenge iframe: " + JSON.stringify({ widgetState, turnstileNetwork, consoleErrors }));
    }

    await page.locator('#login-form input[name="email"]').fill(testEmail);
    await page.locator("#login-password").fill(testPassword);

    // First prove the client refuses to call Supabase without a fresh token.
    await page.evaluate(() => {
      window.__ironTealRealCaptchaToken = window.Captcha.token;
      window.Captcha.token = function () { return ""; };
    });
    await page.locator('#login-form button[type="submit"]').click();
    await page.waitForFunction(() => /Please complete the Cloudflare human check|Cloudflare's human check did not load/.test(
      document.querySelector("#login-status")?.textContent || ""
    ), null, { timeout: 10000 });
    if (authResponses.length !== 0) {
      throw new Error("Login submitted to Supabase without a Turnstile token.");
    }
    await page.evaluate(() => {
      window.Captcha.token = window.__ironTealRealCaptchaToken;
      delete window.__ironTealRealCaptchaToken;
      window.Captcha.reset("turnstile");
    });

    // Wait for a real production Turnstile token. If the challenge needs a human
    // interaction or is blocked in CI, fail clearly without submitting credentials.
    await page.waitForFunction(() => {
      return window.Captcha && window.Captcha.token("turnstile").length > 0;
    }, null, { timeout: 90000 });

    // A reserved .invalid address cannot receive mail or belong to a real reader.
    // One deliberately invalid password request verifies Supabase accepts the
    // Turnstile token and then rejects the non-existent account as expected.
    await page.locator('#login-form button[type="submit"]').click({ clickCount: 2, delay: 40 });
    await page.waitForFunction(() => {
      return document.querySelector("#login-status")?.textContent?.includes("Could not sign in:");
    }, null, { timeout: 30000 });
    await page.waitForTimeout(1200);

    if (authResponses.length !== 1) {
      throw new Error("Expected exactly one auth request despite a double-click; received " + authResponses.length + ".");
    }
    const auth = authResponses[0];
    if (auth.error_code === "captcha_failed") {
      throw new Error("Supabase rejected the live Turnstile token: " + (auth.error || auth.message || "captcha_failed"));
    }
    if (auth.status !== 400 || auth.error_code !== "invalid_credentials") {
      throw new Error("Expected Supabase to accept Turnstile then reject the synthetic account with invalid_credentials; received " + JSON.stringify(auth));
    }
    if (pageErrors.length) throw new Error("Browser JavaScript errors: " + pageErrors.join(" | "));

    console.log(JSON.stringify({
      loginPage: response.status(),
      turnstileWidgetRendered: true,
      missingTokenBlockedBeforeAuth: true,
      productionTurnstileTokenAcceptedBySupabase: true,
      syntheticCredentialsRejectedAsExpected: true,
      duplicateSubmitGuard: "one auth request for a double-click",
      authResult: { status: auth.status, error_code: auth.error_code },
      browserErrors: pageErrors.length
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
