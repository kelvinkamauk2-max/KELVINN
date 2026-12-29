const fs = require("fs");
const assert = require("assert");
const css = fs.readFileSync("homepage-reference.css", "utf8");
const html = fs.readFileSync("index.html", "utf8");
const navStart = html.indexOf('<nav class="mainnav it-mainnav"');
const navEnd = html.indexOf("</nav>", navStart);
const nav = navStart >= 0 && navEnd >= 0 ? html.slice(navStart, navEnd + 6) : "";
assert(nav, "Main navigation must exist");
for (const label of ["Home", "News", "Business", "Technology", "World", "Kenya", "Lifestyle", "Tourism", "Community", "Following", "Mind Games"]) {
  assert(nav.includes(label), "Navigation destination missing: " + label);
}
assert(css.includes("flex-flow:row wrap"), "Navigation must wrap instead of clipping links");
assert(css.includes("min-width:0") && css.includes("max-width:100%"), "Navigation grid item must be allowed to shrink");
assert(css.includes("overflow:visible"), "Wrapped navigation must not be clipped by its own scroll container");
assert(css.includes("@media(max-width:1100px)"), "Tablet/mobile navigation layout must be covered");
assert(css.includes("@media(max-width:520px)"), "Narrow mobile navigation layout must be covered");
console.log("IronTeal homepage navigation overflow checks passed.");
