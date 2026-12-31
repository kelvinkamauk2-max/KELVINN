#!/usr/bin/env node
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migration-47-editorial-review-access.sql", import.meta.url), "utf8");
const page = await readFile(new URL("../editorial-sources.html", import.meta.url), "utf8");
const desk = await readFile(new URL("../desk.html", import.meta.url), "utf8");
const app = await readFile(new URL("../editorial-sources.js", import.meta.url), "utf8");
const board = await readFile(new URL("../board.html", import.meta.url), "utf8");
const apiTest = await readFile(new URL("./test-editorial-source-review-api.mjs", import.meta.url), "utf8");

const checks = [
  ["review migration creates editor/admin source list RPC", /create or replace function public\.get_editorial_source_story_list/.test(migration) && /current_role\(\) in \('editor', 'admin'\)/.test(migration)],
  ["review migration creates author/staff working-copy RPC", /create or replace function public\.get_author_story_working_copy/.test(migration) && /author_id = auth\.uid\(\)[\s\S]*?current_role\(\) in \('editor', 'admin'\)/.test(migration)],
  ["review migration grants execution only to authenticated", /revoke all on function public\.get_editorial_source_story_list\(\)\s+from public, anon, authenticated/.test(migration) && /grant execute on function public\.get_editorial_source_story_list\(\) to authenticated/.test(migration)],
  ["review migration does not change public stories table privileges", !/revoke all privileges on table public\.stories|revoke select on table public\.stories|grant select \(/i.test(migration)],
  ["review page is editor/admin gated and not indexed", /gate\.js[\"']\s+data-roles="editor,admin"/i.test(page) && /noindex,nofollow/.test(page)],
  ["My Desk source-register shortcut is hidden by default and role-gated", /id="source-register-action" class="note" hidden/.test(desk) && /editorAccess = !!/.test(desk)],
  ["My Desk links to the source register only after a non-draft story is saved", /editorAccess && savedStoryId && status !== "draft"/.test(desk) && /editorial-sources\.html\?story=/.test(desk)],
  ["editing an eligible story retains its contextual source-register link", /editorAccess && r\.data\.status !== "draft"/.test(desk) && /encodeURIComponent\(r\.data\.id\)/.test(desk)],
  ["source register deep link selects the requested story instead of an unrelated default", /targetStoryId: new URLSearchParams\(location\.search\)\.get\("story"\)/.test(app) && /if \(state\.targetStoryId\)/.test(app) && /The requested story is not yet available/.test(app)],
  ["board link is hidden until the staff role check succeeds", /id="source-register-link" hidden/.test(board) && /sourceRegisterLink\.hidden = false/.test(board)],
  ["source register records remain separate from public article body", /story_editorial_sources/.test(app) && /source_url/.test(app) && /public_body/.test(app)],
  ["all source URLs are blocked from reader-safe body", /publicBodyUrls\(body\)/.test(app) && /Remove every source link/.test(app)],
  ["preview hostname blocks all writes to production Supabase", /state\.readOnly = isPreviewHost\(\) &&/.test(app) && /All writes are blocked/.test(app)],
  ["review API test verifies public privileges are unchanged", /legacy body SELECT privilege remains unchanged/.test(apiTest) && /Public permissions remain unchanged/.test(apiTest)],
  ["review API test verifies private source and role-checked RPC access", /cannot read private source URL/.test(apiTest) && /can load source-review story queue/.test(apiTest)]
];

let failed = 0;
for (const [name, passed] of checks) {
  console.log((passed ? "PASS " : "FAIL ") + name);
  if (!passed) failed++;
}
if (failed) {
  console.error(failed + " review-only source workspace checks failed.");
  process.exitCode = 1;
} else {
  console.log("All " + checks.length + " review-only source workspace checks passed.");
}
