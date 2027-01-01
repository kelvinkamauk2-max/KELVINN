const fs = require("fs");
const assert = require("assert");
const html = fs.readFileSync("index.html", "utf8");
const css = fs.readFileSync("homepage-reference.css", "utf8");
const globe = fs.readFileSync("kingfisher-globe.svg", "utf8");
assert(!html.includes("\\n<link rel=\"stylesheet\""), "Stylesheet links must be separate HTML tags");
assert(/<aside class="home-community-card"[\s\S]*?<\/aside><\/div>\s*<\/section>/.test(html), "Latest layout must close the sidebar and wrapper exactly once");
const required = [
  'id="today"', 'id="theme-toggle"', 'id="account-links"', 'id="hero-ticker"',
  'id="tick-track"', 'id="lead-story"',
  'class="home-globe-stage"', 'id="top-side"', 'id="latest-list"',
  'class="home-community-card"', 'globe-artifact-meta', 'globe-artifact-footer', 'logo-bird.svg', 'href="mind-games.html#tab-sudoku"',
  'href="mind-games.html#tab-crossword"', 'href="mind-games.html#tab-wordsearch"',
  'id="headlines-list"', 'data-subscribe', 'id="my-reporting"', '<h2>Latest reporting</h2>',
  '<details class="it-menu">', '<a class="it-search-link"', 'src="kingfisher-globe.svg"'
];
for (const fragment of required) assert(html.includes(fragment), "Missing homepage feature: " + fragment);
assert(html.includes('TOP STORY'), "Founder birthday feature must retain its explicit Top Story label");
assert(html.includes('story.html?id=8f31bb0b-510f-4397-a33e-fd342d488167'), "Founder birthday story must link to its published article");
assert(/function pinBirthdayStory\(rows, publishedStory\)[\s\S]*?findIndex[\s\S]*?return \[birthday\]/.test(html), "Founder birthday story must be promoted to the first Latest reporting position even when already present in the feed");
assert(html.includes('src="supabase-config.js"'), "Existing Supabase client configuration must remain wired");
assert(html.includes('src="rms.js"'), "Existing RMS publishing/story loader must remain wired");
assert(html.includes('src="subscribe.js"'), "Existing newsletter subscription handler must remain wired");
assert(/var src = hasCover \? s\.cover_url : fallback;/.test(html), "Homepage story cards must never substitute a generic unrelated cover");
assert(html.includes("else{this.remove()}"), "A broken story-specific image must be removed rather than replaced with unrelated artwork");
assert(!html.includes("The_Blue_Marble_%28remastered%29.jpg") && !html.includes("NASA Apollo 17 Blue Marble"), "Homepage globe must no longer use the NASA Blue Marble image");
assert(html.indexOf("</header>") < html.indexOf('<section id="latest">'), "Lead story section must sit immediately below Breaking News");
assert(!html.includes('class="it-category-strip"') && !html.includes('class="it-home-actions"'), "Duplicate category strip and oversized quick actions must be removed");
assert(/function ticker\(items\)[\s\S]*?var headline = items\[0\]/.test(html), "Breaking News must show one readable, still headline");
assert(css.includes(".home-kingfisher-globe") && css.includes("home-kingfisher-globe"), "Kingfisher Globe artwork must be styled");
assert(css.includes(".home-page #latest .lead-story{grid-column:1;grid-row:1}") && css.includes(".home-page #latest .home-globe-stage{grid-column:2;grid-row:1}"), "Lead story and its cover must lead the desktop layout before the decorative globe");
assert(globe.includes("animateMotion") && globe.includes("bird-orbit"), "Kingfisher must circle the dotted globe");
assert(globe.includes("globe-dots") && globe.includes("city-light") && globe.includes("orbit-ring"), "Globe must include dotted continents, city lights and teal rings");
assert(globe.includes("globe-title") && globe.includes("title-in"), "Kingfisher Globe title must fade in");
assert(css.includes(".it-menu-panel") && css.includes(".it-search-link"), "Compact menu and adjacent search control must be styled");
assert(css.includes("flex-wrap:wrap") && css.includes("overflow-wrap:anywhere"), "Top bar must wrap instead of clipping");
assert(css.includes('it-signature-turn 54s'), "IT signature rotation must be present");
assert(css.includes('prefers-reduced-motion:reduce'), "Reduced-motion support must be present");
assert(css.includes('.front[hidden]'), "Loading state must remain hidden until stories render");
assert(css.includes('.side-story .thumb'), "Supporting stories must retain their cover images");
assert(css.includes('@media(max-width:760px)'), "Mobile layout must be responsive");
console.log("IronTeal reference homepage structure and preservation checks passed.");
