#!/usr/bin/env node
// Release gate: public static article bodies and RSS descriptions must not
// contain external source URLs. Run after scripts/export-stories.js.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const storiesDir = path.join(root, "stories");
const urlPattern = /https?:\/\/[^\s<>"')\]]+/gi;

if (!fs.existsSync(storiesDir)) {
  throw new Error("Static stories directory is missing: " + storiesDir);
}
const files = fs.readdirSync(storiesDir)
  .filter((name) => name.endsWith(".html"))
  .sort();
if (!files.length) {
  throw new Error("No static story pages were found to audit.");
}

const leaks = [];
for (const name of files) {
  const html = fs.readFileSync(path.join(storiesDir, name), "utf8");
  const match = html.match(/<div class="storybody">([\s\S]*?)<\/div>/i);
  if (!match) {
    leaks.push({ file: name, reason: "missing storybody container" });
    continue;
  }
  const urls = Array.from(new Set(match[1].match(urlPattern) || []));
  if (urls.length) leaks.push({ file: name, reason: urls.length + " external URL(s) in reader body" });
}

const feedPath = path.join(root, "feed.xml");
if (fs.existsSync(feedPath)) {
  const feed = fs.readFileSync(feedPath, "utf8");
  const items = Array.from(feed.matchAll(/<item>([\s\S]*?)<\/item>/gi));
  for (let i = 0; i < items.length; i += 1) {
    const description = (items[i][1].match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || "";
    const urls = Array.from(new Set(description.match(urlPattern) || []));
    if (urls.length) leaks.push({ file: "feed.xml item " + (i + 1), reason: urls.length + " external URL(s) in description" });
  }
}

console.log("Audited " + files.length + " static story pages and " +
  (fs.existsSync(feedPath) ? "the RSS feed" : "no RSS feed") + ".");
if (leaks.length) {
  for (const item of leaks) console.error("FAIL " + item.file + ": " + item.reason);
  console.error("Static source-URL privacy audit failed with " + leaks.length + " leak(s).");
  process.exitCode = 1;
} else {
  console.log("PASS: no external source URLs found in public story bodies or RSS descriptions.");
}
