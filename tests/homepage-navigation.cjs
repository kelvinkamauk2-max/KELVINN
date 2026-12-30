const fs = require("fs");
const assert = require("assert");
const css = fs.readFileSync("homepage-reference.css", "utf8");
const html = fs.readFileSync("index.html", "utf8");
const navStart = html.indexOf('<nav class="it-menu-panel"');
const navEnd = html.indexOf("</nav>", navStart);
const nav = navStart >= 0 && navEnd >= 0 ? html.slice(navStart, navEnd + 6) : "";
assert(nav, "Main navigation must exist");
for (const label of ["Home", "Newsroom", "Business", "Technology", "World", "Kenya", "Lifestyle", "Tourism", "Community", "Following", "Mind Games", "Jobs &amp; Careers"]) {
  assert(nav.includes(label), "Navigation destination missing: " + label);
}
assert(html.includes('<details class="it-menu">') && html.includes("<summary aria-label=\"Open site menu\">"), "Main navigation must use an accessible compact menu");
assert(nav.includes('<details class="it-menu-kenya">') && nav.includes('<summary>Kenya</summary>'), "Kenya must have an expandable navigation section");
for (const label of ["Politics &amp; the 2027 election", "Counties · all 47", "Business &amp; money", "Society", "Sports", "Culture", "Explainers", "Constitution and law", "Bill of Rights", "Devolution", "Executive, Parliament", "Court rulings", "IEBC", "Manifestos", "Party alliances", "County budgets", "M-Pesa", "Farming", "Grade%2010", "SHA", "Security", "Road safety", "Athletics", "Music, film", "Wildlife", "Weather", "How to register", "How government works", "history"]) {
  assert(nav.includes(label), "Kenya navigation topic missing: " + label);
}
assert(css.includes(".it-menu-kenya-links") && css.includes("grid-template-columns:repeat(2,minmax(0,1fr))"), "Kenya submenu must have responsive grouped links");
assert(html.indexOf('class="it-brand-lockup"') < html.indexOf('class="it-search-link"') && html.indexOf('class="it-search-link"') < html.indexOf('class="it-menu"'), "Search must sit beside the brand and before the menu");
assert(css.includes(".it-menu-panel") && css.includes("max-height:min(70vh,32rem)"), "Menu must remain scrollable on short screens");
assert(css.includes("min-width:0") && css.includes("max-width:100%"), "Header items must be allowed to shrink");
assert(css.includes("@media(max-width:760px)") && css.includes("@media(max-width:430px)"), "Tablet and narrow mobile header layouts must be covered");
console.log("IronTeal homepage navigation overflow checks passed.");
