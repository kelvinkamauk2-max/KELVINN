const fs = require("fs");
const assert = require("assert");
const html = fs.readFileSync("index.html", "utf8");
const css = fs.readFileSync("homepage-reference.css", "utf8");
const js = fs.readFileSync("homepage-enhancements.js", "utf8");

for (const fragment of [
  'id="nairobi-weather"', 'id="it-language"', 'id="theme-toggle"',
  'href="community.html"', 'href="mind-games.html"', 'class="it-weather-wrap"'
]) assert(html.includes(fragment), "Missing homepage enhancement: " + fragment);

assert(html.includes('src="homepage-enhancements.js" defer'), "Enhancement script must load deferred");
assert(html.indexOf('id="it-language"') < html.indexOf('id="theme-toggle"'), "Language selector must remain before the theme control in the action bar");
assert(js.includes("api.open-meteo.com/v1/forecast"), "Nairobi weather must use the no-key weather endpoint");
assert(js.includes('weather.textContent = "Nairobi · Weather unavailable"'), "Weather failure must degrade gracefully");
assert(!js.includes("translate.google.com/translate"), "Legacy Google Translate redirect must be removed");
assert(html.includes('src="translation-client.js" defer'), "Homepage must load the optional native translation client");
assert(css.includes(".topbar-in") && css.includes("flex-wrap:wrap"), "Top bar must wrap on narrow viewports");
assert(css.includes(".theme-btn>span:not(.ico-sun):not(.ico-moon){display:none}"), "Dark mode control must be icon-only");
assert(!html.includes('class="it-home-actions"'), "Redundant quick-action row must be removed");
assert(css.includes(":focus-visible"), "New controls must retain visible keyboard focus");
console.log("IronTeal homepage enhancements checks passed.");
