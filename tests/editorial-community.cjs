"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const css = fs.readFileSync(path.join(root, "editorial-community.css"), "utf8");
const story = fs.readFileSync(path.join(root, "story.html"), "utf8");
const home = fs.readFileSync(path.join(root, "index.html"), "utf8");
const community = fs.readFileSync(path.join(root, "community.html"), "utf8");
const dashboard = fs.readFileSync(path.join(root, "dashboard.html"), "utf8");
const siteCss = fs.readFileSync(path.join(root, "style.css"), "utf8");
const checks = [
  ["homepage loads the scoped editorial experience", /editorial-community\.css/.test(home) && /<body class="home-page">/.test(home)],
  ["homepage story hierarchy and card styling are scoped", css.includes(".home-page #latest .front") && css.includes(".home-page .home-grid .storycard")],
  ["mobile homepage navigation remains touch-scrollable and keyboard reachable", css.includes(".home-page nav.mainnav .wrap") && css.includes("scroll-snap-type:x proximity") && css.includes(".home-page nav.mainnav a") && css.includes("min-height:3rem")],
  ["story page loads the additive editorial stylesheet", /editorial-community\.css/.test(story)],
  ["article shell is scoped without changing story data flow", /class="wrap article story-reading-layout"/.test(story)],
  ["article cover uses a responsive editorial crop", /\.story-reading-layout>\.hero[\s\S]*?aspect-ratio:16\/9/.test(css)],
  ["article body uses readable measure and leading", /\.story-reading-layout>\.storybody[\s\S]*?max-width:68ch[\s\S]*?line-height:1\.86/.test(css)],
  ["author and related-story sections receive editorial hierarchy", /\.story-reading-layout \.author-card/.test(css) && /\.story-reading-layout \.related-grid/.test(css)],
  ["community page loads the same isolated stylesheet", /editorial-community\.css/.test(community)],
  ["community layout has responsive member cards", /\.community-page \.member-grid/.test(css) && /@media\(max-width:40rem\)[\s\S]*?grid-template-columns:1fr/.test(css)],
  ["community search retains visible keyboard focus", /\.community-page \.community-toolbar input:focus-visible[\s\S]*?outline:3px solid var\(--mark\)/.test(css)],
  ["reduced-motion preferences are respected", /@media\(prefers-reduced-motion:reduce\)/.test(css)],
  ["dashboard KPI cards are real keyboard-accessible links", /<a class="dash-kpi" href=/.test(dashboard) && /aria-label="Open /.test(dashboard)],
  ["writer applications link to their decision section", /label: "Writer applications"[\s\S]*?href: "#office"/.test(dashboard)],
  ["review and ready-to-publish cards open their matching queues", /label: "In review"[\s\S]*?href: "#review-list"/.test(dashboard) && /label: "Ready to publish"[\s\S]*?href: "#approved-list"/.test(dashboard)],
  ["draft, published and weekly cards open useful destinations", /label: "Drafts"[\s\S]*?href: "desk.html"/.test(dashboard) && /label: "Published"[\s\S]*?href: "#published-list"/.test(dashboard) && /label: "This week"[\s\S]*?href: "#rhythm"/.test(dashboard)],
  ["dashboard KPI cards have visible focus and responsive layout", /\.dash-kpi:focus-visible/.test(siteCss) && /repeat\(auto-fit,minmax\(min\(100%,155px\),1fr\)\)/.test(siteCss)]
];
for (const [label, pass] of checks) {
  console.log((pass ? "PASS " : "FAIL ") + label);
  assert.ok(pass, label);
}
console.log("Editorial and community checks passed: " + checks.length);
