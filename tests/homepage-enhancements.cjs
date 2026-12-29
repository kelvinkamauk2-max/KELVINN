const fs = require("fs");
const assert = require("assert");
const html = fs.readFileSync("index.html", "utf8");
const css = fs.readFileSync("homepage-reference.css", "utf8");
const js = fs.readFileSync("homepage-enhancements.js", "utf8");

for (const fragment of [
  'id="nairobi-weather"', 'id="it-language"', 'aria-label="Quick actions"',
  'href="#latest">', 'href="#headlines">', 'href="#my-reporting">',
  'href="community.html"', 'href="mind-games.html"'
]) assert(html.includes(fragment), "Missing homepage enhancement: " + fragment);

assert(html.includes('src="homepage-enhancements.js" defer'), "Enhancement script must load deferred");
assert(html.indexOf('id="it-language"') < html.indexOf('id="theme-toggle"'), "Language selector must remain before the theme control in the action bar");
assert(js.includes("api.open-meteo.com/v1/forecast"), "Nairobi weather must use the no-key weather endpoint");
assert(js.includes('weather.textContent = "Nairobi · Weather unavailable"'), "Weather failure must degrade gracefully");
assert(js.includes("translate.google.com/translate"), "Language choices must open a translated page");
assert(css.includes(".it-home-actions"), "Quick actions must be styled");
assert(css.includes("@media(max-width:760px)"), "Quick actions must be responsive");
assert(css.includes(":focus-visible"), "New controls must retain visible keyboard focus");
console.log("IronTeal homepage enhancements checks passed.");
