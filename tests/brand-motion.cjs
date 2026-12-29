"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const css = fs.readFileSync(path.join(root, "style.css"), "utf8");
const logo = fs.readFileSync(path.join(root, "logo.svg"), "utf8");
const svg = fs.readFileSync(path.join(root, "kingfisher-globe.svg"), "utf8");
const checks = [
  ["existing globe rotation remains present", /\.globe\s*\{[^}]*animation:\s*globe-spin\s+180s/i.test(css) || /\.masthead \.globe\s*\{[^}]*animation-duration:\s*90s/i.test(css)],
  ["brand signature receives continuous rotation", /img\[src\$="logo\.svg"\],\s*\.logo,\s*\.logo-sm\s*\{[^}]*animation:\s*it-signature-spin\s+54s\s+linear\s+infinite/s.test(css)],
  ["globe motion is tuned for visibility", /\.masthead \.globe\s*\{[^}]*animation-duration:\s*90s/s.test(css)],
  ["signature spin keyframes exist", /@keyframes it-signature-spin[\s\S]*?to\s*\{\s*transform:\s*rotate\(360deg\)/.test(css)],
  ["reduced-motion users are respected", /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*img\[src\$="logo\.svg"\][^}]*animation:\s*none\s*!important/s.test(css)],
  ["teal bird artwork is embedded in IT signature", /<g transform="translate\(55\.9 10\.5\) scale\(0\.21\)">/.test(logo)],
  ["bird uses turquoise primary colour", /fill="#2DD4BF"/.test(logo)],
  ["bird uses deep teal secondary colour", /fill="#0D9488"/.test(logo)],
  ["mint beak highlight is preserved", /fill="#D9FFF8"/.test(logo)],
  ["homepage mobile navigation supports touch scrolling", /nav\.mainnav \.wrap\s*\{[^}]*scroll-snap-type:\s*x proximity/s.test(css) && /-webkit-overflow-scrolling:\s*touch/s.test(css)],
  ["mobile navigation links meet comfortable touch height", /nav\.mainnav a\s*\{[^}]*min-height:\s*2\.9rem/s.test(css)],
  ["homepage controls have visible keyboard focus", /\.masthead \.btn:focus-visible,\s*nav\.mainnav a:focus-visible\s*\{[^}]*outline:\s*3px solid #D9FFF8/s.test(css)],
  ["mobile hero scales the globe and brand lockup", /\.masthead \.globe\s*\{[^}]*width:\s*min\(118vw, 34rem\)/s.test(css) && /\.masthead \.mark-badge\s*\{[^}]*width:\s*clamp\(3\.8rem, 17vw, 5rem\)/s.test(css)],
  ["kingfisher has independently animated near and far wings", /class="wing wing-near"[\s\S]*?animateTransform[\s\S]*?class="wing wing-far"/.test(svg) || /class="wing wing-far"[\s\S]*?animateTransform[\s\S]*?class="wing wing-near"/.test(svg)],
  ["kingfisher wings contain layered feather shapes", /class="feather-tips"/.test(svg) && /stroke="#b7fff4"/.test(svg) && /stroke="#52e7d5"/.test(svg)],
  ["wing beats use smooth spline timing", /keySplines="\.35 0 \.65 1;\.35 0 \.65 1"/.test(svg)],
  ["reduced-motion disables bird motion", /prefers-reduced-motion:reduce\)\{\.kingfisher animateMotion,.kingfisher animateTransform/.test(svg)],
  ["Claude visual reference is preserved in source metadata", /https:\/\/claude\.ai\/code\/artifact\/59df7f6c-98a8-43c4-9e18-0733095500fb/.test(svg)]
];
for (const [label, pass] of checks) {
  console.log((pass ? "PASS " : "FAIL ") + label);
  assert.ok(pass, label);
}
console.log("IronTeal brand motion checks passed: " + checks.length);
