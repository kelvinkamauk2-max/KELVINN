#!/usr/bin/env node
import { readFile } from "node:fs/promises";
const page = await readFile(new URL("../editorial-sources.html", import.meta.url), "utf8");
const app = await readFile(new URL("../editorial-sources.js", import.meta.url), "utf8");
const reader = await readFile(new URL("../story.html", import.meta.url), "utf8");
const checks = [
  ["source register is editor/admin gated", /gate\.js["']\s+data-roles="editor,admin"/i.test(page)],
  ["board links to the source register", /editorial-sources\.html/i.test(await readFile(new URL("../board.html", import.meta.url), "utf8"))],
  ["private source fields are managed separately", /story_editorial_sources/.test(app) && /source_url/.test(app) && /verification_note/.test(app)],
  ["all five source classifications are available", ["internal_reporting","background_research","public_citation","image_credit","legal_reference"].every((type) => app.includes(type))],
  ["source classification requires an explicit choice", /Choose a classification/.test(page) && /Choose the correct source classification/.test(app)],
  ["public image-credit text cannot contain a source URL", /Public attribution text must not contain a source URL/.test(app)],
  ["source register navigation is hidden until editor/admin role check", /id="source-register-link" hidden/.test(await readFile(new URL("../board.html", import.meta.url), "utf8")) && /sourceRegisterLink\.hidden = false/.test(await readFile(new URL("../board.html", import.meta.url), "utf8"))],
  ["unmatched working-copy URLs require manual classification", /URLs found in the working copy/.test(page) && /Classify every source manually/.test(page) && /Review this URL/.test(app)],
  ["reader-safe body requires explicit human confirmation", /review-confirm/.test(page) && /have reviewed every URL/.test(page)],
  ["review completion checks every URL is registered", /found\.filter\(function \(url\) \{ return !isRecorded\(url\); \}\)/.test(app)],
  ["source changes invalidate previous reader approval", /invalidateReviewBeforeSourceChange/.test(app) && /source_privacy_reviewed_at: null/.test(app)],
  ["private source URLs are blocked from reader-safe body", /publicBodyLeaks/.test(app) && /source_type === "public_citation"/.test(app)],
  ["reader-visible URLs must be approved public citations", /unapprovedPublicUrls/.test(app) && /not explicitly approved public citations/.test(app)],
  ["preview mode blocks all writes against production Supabase", /state\.readOnly = isPreviewHost\(\)/.test(app) && /All writes are blocked/.test(app)],
  ["source manager does not invoke publishing or newsletter actions", !/from\(["']newsletter_subscribers|from\(["']social_posts|rpc\(["']publish/i.test(app)],
  ["story privacy preview calls reviewed RPC", /get_public_story_content/.test(reader)],
  ["story privacy preview never falls back to stories.body", /Explicit preview mode is fail-closed/.test(reader) && /if \(privacyPreview\)[\s\S]*?get_public_story_content[\s\S]*?else \{[\s\S]*?from\("stories"\)\.select\("\*"\)/.test(reader)]
];
let failed = 0;
for (const [name, pass] of checks) {
  console.log((pass ? "PASS " : "FAIL ") + name);
  if (!pass) failed++;
}
if (failed) {
  console.error(failed + " editorial source interface checks failed.");
  process.exitCode = 1;
} else console.log("All " + checks.length + " editorial source interface checks passed.");