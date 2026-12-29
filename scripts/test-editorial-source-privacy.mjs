#!/usr/bin/env node
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/patches/editorial-source-privacy-already-applied.sql", import.meta.url), "utf8");
const review = await readFile(new URL("../supabase/migration-47-editorial-review-access.sql", import.meta.url), "utf8");
const protection = await readFile(new URL("../supabase/migration-48-protect-story-working-copy.sql", import.meta.url), "utf8");
const protectionTest = await readFile(new URL("../supabase/tests/story-working-copy-access.sql", import.meta.url), "utf8");
const sqlTest = await readFile(new URL("../supabase/tests/editorial-source-privacy.sql", import.meta.url), "utf8");

const checks = [
  ["private source register", /create table if not exists public\.story_editorial_sources/i],
  ["RLS enabled and forced", /enable row level security[\s\S]*?force row level security/i],
  ["editor/admin-only policy", /current_role\(\) in \('editor', 'admin'\)/i],
  ["source table grants revoked before editor grant", /revoke all on public\.story_editorial_sources from public, anon, authenticated/i],
  ["reader-safe body is separate", /add column if not exists public_body text/i],
  ["RPC requires completed human review", /s\.source_privacy_reviewed_at is not null[\s\S]*?s\.public_body is not null/i],
  ["RPC never falls back to working body", !/select[\s\S]{0,500}s\.body[\s\S]{0,500}from public\.stories/i.test(migration)],
  ["image credits expose text only", /returns table \(credit_text text\)/i],
  ["no public source-list RPC", !/get_public_story_sources/i.test(migration)],
  ["no historical body rewrite", !/update\s+public\.stories\s+set\s+body\s*=/i.test(migration)],
  ["no publication status rewrite", !/update\s+public\.stories\s+set\s+status\s*=/i.test(migration)],
  ["migration 47 adds review RPCs without changing public story permissions", /get_editorial_source_story_list/.test(review) && /get_author_story_working_copy/.test(review) && !/revoke all privileges on table public\.stories/i.test(review)],
  ["migration 47 limits both RPCs to authenticated users", /revoke all on function public\.get_editorial_source_story_list\(\)\s+from public, anon, authenticated/i.test(review) && /grant execute on function public\.get_editorial_source_story_list\(\)\s+to authenticated/i.test(review) && /revoke all on function public\.get_author_story_working_copy\(uuid\)\s+from public, anon, authenticated/i.test(review) && /grant execute on function public\.get_author_story_working_copy\(uuid\)\s+to authenticated/i.test(review)],
  ["migration 47 source list RPC is editor/admin checked", /get_editorial_source_story_list[\s\S]*?current_role\(\) in \('editor', 'admin'\)/i.test(review)],
  ["migration 47 working-copy RPC checks ownership or staff role", /get_author_story_working_copy[\s\S]*?author_id = auth\.uid\(\)[\s\S]*?current_role\(\) in \('editor', 'admin'\)/i.test(review)],
  ["migration 48 revokes broad anonymous story privileges", /revoke all privileges on table public\.stories from anon/i.test(protection)],
  ["migration 48 removes table-level SELECT from authenticated readers", /revoke select on table public\.stories from authenticated/i.test(protection)],
  ["migration 48 grants only explicit public metadata columns", /grant select \(id, title, dek, category, author_id, author_name, published_at,[\s\S]*?sponsor_name, status\)/i.test(protection)],
  ["editorial queue RPC is role checked", /get_editorial_queue[\s\S]*?current_role\(\) in \('editor', 'admin'\)/i.test(protection)],
  ["SQL test rejects anon and reader body access", /has_column_privilege\('anon', 'public\.stories', 'body', 'SELECT'\)/i.test(protectionTest) && /has_column_privilege\('authenticated', 'public\.stories', 'body', 'SELECT'\)/i.test(protectionTest)],
  ["SQL test verifies anon story writes are revoked", /has_table_privilege\('anon', 'public\.stories', 'INSERT'\)/i.test(protectionTest)],
  ["SQL runtime test checks anon privilege", /has_table_privilege\('anon', 'public\.story_editorial_sources', 'SELECT'\)/i.test(sqlTest)],
  ["SQL runtime test inspects RLS policy", /pg_policies/i.test(sqlTest)],
  ["SQL runtime test rolls back", /begin;[\s\S]*rollback;/i.test(sqlTest)],
];

let failed = 0;
for (const [name, check] of checks) {
  const passed = typeof check === "boolean" ? check : check.test(migration);
  console.log((passed ? "PASS " : "FAIL ") + name);
  if (!passed) failed++;
}
if (failed) {
  console.error(failed + " editorial source privacy checks failed.");
  process.exitCode = 1;
} else {
  console.log("All " + checks.length + " editorial source privacy checks passed.");
}
