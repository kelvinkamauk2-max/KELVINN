#!/usr/bin/env node
/**
 * Validate local href/src references in committed HTML pages.
 * External URLs are deliberately not fetched: this keeps CI deterministic and
 * avoids failing builds because a third-party website is temporarily offline.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ignoredDirectories = new Set([".git", ".github", "node_modules", "vendor"]);
const htmlFiles = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".well-known") continue;
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) walk(path.join(directory, entry.name));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".html")) {
      htmlFiles.push(path.join(directory, entry.name));
    }
  }
}

function attributes(markup) {
  const found = [];
  const pattern = /\b(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  let match;
  while ((match = pattern.exec(markup))) {
    found.push({ attribute: match[1].toLowerCase(), value: match[2] ?? match[3] ?? match[4] ?? "" });
  }
  return found;
}

function anchorIds(markup) {
  const ids = new Set();
  const pattern = /\b(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let match;
  while ((match = pattern.exec(markup))) ids.add(match[1] ?? match[2] ?? "");
  return ids;
}

function resolveLocalReference(sourceFile, rawValue) {
  const value = rawValue.trim().replaceAll("&amp;", "&");
  if (!value || value === "#" || value.startsWith("#") && value.length === 1) return null;
  if (/^(?:https?:|mailto:|tel:|data:|javascript:|blob:)/i.test(value) || value.startsWith("//")) return null;
  if (/[{}<>]/.test(value)) return null; // template/runtime-generated value
  let parsed;
  try {
    parsed = new URL(value, "https://ironteal.invalid/" + path.relative(root, sourceFile).split(path.sep).join("/"));
  } catch {
    return { error: "invalid URL reference" };
  }
  let pathname;
  try { pathname = decodeURIComponent(parsed.pathname); }
  catch { return { error: "invalid URL encoding" }; }
  const relative = pathname.replace(/^\/+/, "");
  let target = path.resolve(root, relative || path.relative(root, sourceFile));
  if (!target.startsWith(root + path.sep) && target !== root) return { error: "path escapes site root" };

  const candidates = [target];
  if (!path.extname(target)) candidates.push(target + ".html", path.join(target, "index.html"));
  else if (fs.existsSync(target) && fs.statSync(target).isDirectory()) candidates.unshift(path.join(target, "index.html"));
  const resolved = candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
  if (!resolved) return { error: "target file does not exist", target: path.relative(root, target) || "." };
  return { target: resolved, fragment: parsed.hash ? decodeURIComponent(parsed.hash.slice(1)) : "" };
}

walk(root);
htmlFiles.sort();
const errors = [];
let checked = 0;

for (const sourceFile of htmlFiles) {
  const markup = fs.readFileSync(sourceFile, "utf8");
  const sourceName = path.relative(root, sourceFile).split(path.sep).join("/");
  // Ignore JavaScript/template source: it may contain HTML strings with
  // runtime-generated href/src values that cannot be resolved statically.
  // Keep script opening tags so literal external/local script src attributes
  // are still validated.
  const staticMarkup = markup.replace(/<script\\b([^>]*)>[\\s\\S]*?<\\/script\\s*>/gi, "<script $1></script>");
  const refs = attributes(staticMarkup);
  for (const ref of refs) {
    const result = resolveLocalReference(sourceFile, ref.value);
    if (!result) continue;
    checked++;
    if (result.error) {
      errors.push(`${sourceName}: ${ref.attribute}="${ref.value}" — ${result.error}`);
      continue;
    }
    if (result.fragment && result.target.toLowerCase().endsWith(".html")) {
      const targetMarkup = result.target === sourceFile ? markup : fs.readFileSync(result.target, "utf8");
      if (!anchorIds(targetMarkup).has(result.fragment)) {
        errors.push(`${sourceName}: ${ref.attribute}="${ref.value}" — anchor #${result.fragment} not found in ${path.relative(root, result.target)}`);
      }
    }
  }
}

console.log(`Checked ${checked} local references across ${htmlFiles.length} HTML pages.`);
if (errors.length) {
  console.error(`Found ${errors.length} broken local reference(s):`);
  for (const error of errors) console.error(`::error::${error}`);
  process.exit(1);
}
console.log("All local HTML links and assets resolve.");
