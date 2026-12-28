#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migration-45-editorial-source-privacy.sql", import.meta.url), "utf8");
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
  ["SQL runtime test checks anon privilege", /has_table_privilege\('anon', 'public\.story_editorial_sources', 'SELECT'\)/i.test(sqlTest)],
  ["SQL runtime test inspects RLS policy", /pg_policies/i.test(sqlTest)),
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
