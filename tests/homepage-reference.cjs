const fs = require("fs");
const assert = require("assert");
const html = fs.readFileSync("index.html", "utf8");
const css = fs.readFileSync("homepage-reference.css", "utf8");
assert(!html.includes("\\n<link rel=\"stylesheet\""), "Stylesheet links must be separate HTML tags");
assert(/<aside class="home-community-card"[\s\S]*?<\/aside><\/div>\s*<\/section>/.test(html), "Latest layout must close the sidebar and wrapper exactly once");
const required = [
  'id="today"', 'id="theme-toggle"', 'id="account-links"', 'id="hero-ticker"',
  'id="tick-track"', 'class="it-category-strip"', 'id="lead-story"',
  'class="home-globe-stage"', 'id="top-side"', 'id="latest-list"',
  'class="home-community-card"', 'logo-bird.svg', 'href="mind-games.html#tab-sudoku"',
  'href="mind-games.html#tab-crossword"', 'href="mind-games.html#tab-wordsearch"',
  'id="headlines-list"', 'data-subscribe', 'id="my-reporting"', '<h2>Latest News</h2>'
];
for (const fragment of required) assert(html.includes(fragment), "Missing homepage feature: " + fragment);
assert(html.includes('src="supabase-config.js"'), "Existing Supabase client configuration must remain wired");
assert(html.includes('src="rms.js"'), "Existing RMS publishing/story loader must remain wired");
assert(html.includes('src="subscribe.js"'), "Existing newsletter subscription handler must remain wired");
assert(/var src = hasCover \? s\.cover_url : fallback;/.test(html), "Homepage story cards must never substitute a generic unrelated cover");
assert(html.includes("else{this.remove()}"), "A broken story-specific image must be removed rather than replaced with unrelated artwork");
assert(html.includes("The_Blue_Marble_%28remastered%29.jpg") && html.includes("NASA Apollo 17 Blue Marble"), "Hero globe must use a real, attributed Earth photograph centred on Africa");
assert(css.includes('.home-earth{') && css.includes('it-earth-turn 120s') && css.includes('rotateY(360deg)'), "Real globe must retain slow rotation");
assert(css.includes('it-signature-turn 54s'), "IT signature rotation must be present");
assert(css.includes('prefers-reduced-motion:reduce'), "Reduced-motion support must be present");
assert(css.includes('.front[hidden]'), "Loading state must remain hidden until stories render");
assert(css.includes('.side-story .thumb'), "Supporting stories must retain their cover images");
assert(css.includes('@media(max-width:760px)'), "Mobile layout must be responsive");
console.log("IronTeal reference homepage structure and preservation checks passed.");
