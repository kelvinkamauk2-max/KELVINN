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
  'id="top-side"', 'id="latest-list"',
  'class="home-community-card"', 'globe-artifact-meta', 'globe-artifact-footer', 'logo-bird.svg', 'href="mind-games.html#tab-sudoku"',
  'href="mind-games.html#tab-crossword"', 'href="mind-games.html#tab-wordsearch"',
  'id="headlines-list"', 'data-subscribe', 'id="my-reporting"', '<h2>Featured lead story</h2>',
  '<details class="it-menu">', '<a class="it-search-link"', 'src="kingfisher-globe.svg"'
];
for (const fragment of required) assert(html.includes(fragment), "Missing homepage feature: " + fragment);
assert(!html.includes('id="founder-birthday-top-story"'), "The expired Founder birthday banner must be removed from the homepage");
assert(!html.includes('story.html?id=8f31bb0b-510f-4397-a33e-fd342d488167'), "The birthday story must not be promoted from the homepage");
assert(/function excludeBirthdayStory\(rows\)[\s\S]*?story\.id !== birthdayStoryId/.test(html), "The birthday story must be excluded from homepage story results");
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
assert(css.includes(".home-page #latest .front") && css.includes("grid-template-columns:minmax(0,1.25fr) minmax(14rem,.75fr)"), "Lead story and Top Stories must use the expanded two-column layout");
assert(html.includes("class=\"it-header-globe home-globe-stage\"") && html.includes("class=\"home-kingfisher-globe\""), "Animated Living Globe must sit in the brand header");
assert(css.includes(".home-page .it-header-globe .home-kingfisher-globe"), "Header globe artwork must have compact header-specific sizing");
assert(html.includes("home-knowledge-desk") && (html.match(/class=\"home-knowledge-card\"/g)||[]).length===4, "Beyond the Headlines must expose four knowledge destinations");
assert(html.includes("Edited before publication") && html.includes("Sources and corrections matter") && html.includes("Independence is disclosed"), "Trust panel must provide useful editorial-process information");
assert((html.match(/Submit a story tip or correction/g)||[]).length===1, "Reader tip/correction action must appear once and be distinct from financial support");
assert(html.includes('id="support" class="home-trust-panel"'), "Legacy support links must land on the IronTeal Promise");
assert(html.includes('href="support.html">Support IronTeal ↗</a>'), "The Promise must link to the dedicated reader-support page");
assert(!html.includes('<section id="support">'), "Payment details must not occupy a second homepage appeal");
assert(html.includes('id="home-context-brief"') && html.includes('The Context Brief'), "Homepage must fill the former payment-section space with the Context Brief");
assert(html.includes('src="homepage-context-brief.js"'), "Context Brief must use its isolated lead-story binding");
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

assert(html.includes('id="home-live-coverage"') && html.includes('id="home-live-content"'), "Live coverage must have a dedicated newsroom area");
assert(html.includes('id="home-latest-news"') && html.includes('id="home-latest-feed"'), "Latest news must have a dedicated published-feed area");
assert(html.includes('id="home-topic-sections"') && html.includes('id="home-topic-grid"'), "Topic sections must render from the published feed");
assert(html.includes('id="home-analysis-opinion"') && html.includes('id="home-analysis-grid"'), "Analysis and opinion must have a distinct editorial area");
assert(html.includes('id="home-multimedia"') && html.includes('home-multimedia-card'), "Multimedia destinations must be present");
assert(html.includes('id="home-recommendations"') || html.includes('class="home-recommendations"'), "Newsletter must include recommended reading");
assert(html.includes('src="homepage-editorial-sections.js"') && html.includes('href="feed.xml"'), "Homepage editorial sections must use the published feed");
assert(html.includes('href="masthead.html"') && html.includes('href="policies.html"'), "Footer must retain editorial standards and policy links");
assert(html.includes('id="hero-ticker"') && html.includes('class="masthead it-home-header"'), "Breaking alert and masthead must remain in the established header");

console.log("IronTeal complete newsroom homepage structure and preservation checks passed.");
