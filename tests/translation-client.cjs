const fs = require("fs");
const assert = require("assert");
const vm = require("vm");
const client = fs.readFileSync("translation-client.js", "utf8");
const config = fs.readFileSync("translation-config.js", "utf8");
const html = fs.readFileSync("index.html", "utf8");
const globe = fs.readFileSync("living-globe.html", "utf8");
const workerEndpoint = "https://ironteal-translation.kelvinkamauk2.workers.dev/";
assert(client.includes("window.IT_TRANSLATION_ENDPOINT"), "Endpoint must be configurable");
const previewConfig = { window: {}, location: { hostname: "feature-free-translation-liv.ironteal.pages.dev" } };
vm.runInNewContext(config, previewConfig);
assert.equal(previewConfig.window.IT_TRANSLATION_ENDPOINT, workerEndpoint,
  "The deployed Worker must be configured on this branch preview");
const productionConfig = { window: {}, location: { hostname: "ironteal.pages.dev" } };
vm.runInNewContext(config, productionConfig);
assert.equal(productionConfig.window.IT_TRANSLATION_ENDPOINT, workerEndpoint,
  "The verified Worker must be configured for production activation");
assert(client.includes("document.createTreeWalker"), "Client must collect visible text nodes");
assert(client.includes("restore()"), "Original text must be restorable");
assert(client.includes('target === "ar" ? "rtl" : "ltr"'), "Arabic must use RTL direction");
assert(client.includes("original English page is unchanged"), "Failure must preserve English");
assert(client.includes("parent.closest(excluded)"), "Private and non-content controls must be excluded");
assert(html.includes('href="living-globe.html"') && html.includes("01 · GLOBAL VIEW"), "Global View must link to Living Globe");
assert(html.includes('src="translation-client.js" defer'), "Homepage must load the optional client");
assert(globe.includes('id="it-language"') && globe.includes('src="translation-config.js" defer') && globe.includes('src="translation-client.js" defer'), "Living Globe must expose the language selector and config-first client");
console.log("IronTeal translation client and Global View navigation checks passed.");
