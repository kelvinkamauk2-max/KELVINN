#!/usr/bin/env node
import { readFile } from "node:fs/promises";
const page = await readFile(new URL("../editorial-sources.html", import.meta.url), "utf8");
const app = await readFile(new URL("../editorial-sources.js", import.meta.url), "utf8");
const reader = await readFile(new URL("../story.html", import.meta.url), "utf8");
const board = await readFile(new URL("../board.html", import.meta.url), "utf8");
const desk = await readFile(new URL("../desk.html", import.meta.url), "utf8");
const exporter = await readFile(new URL("../scripts/export-stories.js", import.meta.url), "utf8");
const staticAudit = await readFile(new URL("../scripts/audit-static-story-source-urls.mjs", import.meta.url), "utf8");
const exportTest = await readFile(new URL("../scripts/test-reviewed-static-export.mjs", import.meta.url), "utf8");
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
  ["every source URL remains private regardless of classification", /publicBodyLeaks/.test(app) && !/source_type === "public_citation"\s*\) return false/.test(app)],
  ["reader-safe body rejects every HTTP or HTTPS URL", /publicBodyUrls\(body\)/.test(app) && /Remove every source link/.test(app)],
  ["static export reads reviewed public content only through the RPC", /get_public_story_content/.test(exporter) && !/stories\?select=id,title,dek,body/.test(exporter)],
  ["static export always uses the public anon key", /return \{ url, key: anon \}/.test(exporter) && !/const service =/.test(exporter)],
  ["static export refuses source URLs in approved public content", /sourceUrls\(publicText\)/.test(exporter) && /Source URLs must remain private/.test(exporter)],
  ["unreviewed static stories receive a safe holding page", /awaiting its human source-privacy review/.test(exporter) && !/full text will be archived here shortly/.test(exporter)],
  ["static export uses only approved public image-credit text", /get_public_story_image_credits/.test(exporter) && /publicImageCredits/.test(exporter)],
  ["dynamic reader shows approved image credits outside preview mode", /privacyCredits\.length/.test(reader) && !/privacyPreview\s*&&\s*privacyCredits\.length/.test(reader)],
  ["release audit scans static story bodies and RSS descriptions", /storybody/.test(staticAudit) && /feed\.xml/.test(staticAudit) && /process\.exitCode = 1/.test(staticAudit)],
  ["local exporter integration test covers pending and reviewed stories", /awaiting its human source-privacy review/.test(exportTest) && /Approved reader-safe story text/.test(exportTest) && /private source URL/i.test(exportTest)],
  ["preview mode blocks all writes against production Supabase", /state\.readOnly = isPreviewHost\(\)/.test(app) && /All writes are blocked/.test(app)],
  ["source manager does not invoke publishing or newsletter actions", !/from\(["']newsletter_subscribers|from\(["']social_posts|rpc\(["']publish/i.test(app)],
  ["all dynamic story reads use the reviewed public RPC", /get_public_story_content/.test(reader) && !/from\(["']stories["']\)\.select\(["']\*["']\)/.test(reader)],
  ["unreviewed dynamic stories preserve the existing static archive route", /archivePath = "\/stories\/"\.*/.test(reader) && /location\.replace\(archivePath\)/.test(reader)],
  ["privacy preview is opt-in and never redirects unreviewed stories to the static archive", /var privacyPreview = new URLSearchParams\(location\.search\)\.get\("sourcePrivacyPreview"\) === "1"/.test(reader) && /if \(!privacyPreview\) \{[\s\S]*?location\.replace\(archivePath\)/.test(reader)],
  ["editorial board reads working copy only through protected RPC", /get_editorial_queue/.test(board) && !/from\(["']stories["']\)[\s\S]{0,120}select\([^)]*body/.test(board)],
  ["editorial published and fee views use protected RPCs", /get_editorial_published_stories/.test(board) && /get_editorial_fee_ledger/.test(board)],
  ["writers desk uses protected list and working-copy RPCs", /get_author_desk_stories/.test(desk) && /get_author_story_working_copy/.test(desk) && !/from\(["']stories["']\)\.select\([^)]*body/.test(desk)],
  ["source manager reads protected story list and body RPCs", /get_editorial_source_story_list/.test(app) && /get_author_story_working_copy/.test(app) && !/from\(["']stories["']\)\.select\(["']body["']\)/.test(app)]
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