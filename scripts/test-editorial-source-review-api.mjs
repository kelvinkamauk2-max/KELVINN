#!/usr/bin/env node
// Tests the review-only migration against disposable local Supabase.
// This phase intentionally leaves legacy stories.body table privileges unchanged.
const required = [
  "SUPABASE_PREVIEW_URL", "SUPABASE_PREVIEW_ANON_KEY",
  "PREVIEW_EDITOR_JWT", "PREVIEW_READER_JWT", "PREVIEW_ADMIN_JWT",
  "CONFIRM_PREVIEW_ONLY"
];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) throw new Error("Local review test requires: " + missing.join(", "));
const base = process.env.SUPABASE_PREVIEW_URL.replace(/\/$/, "");
if (process.env.CONFIRM_PREVIEW_ONLY !== "YES") throw new Error("Set CONFIRM_PREVIEW_ONLY=YES only for a disposable local database.");
if (/cdfxfyfaienxromeokxw/.test(base)) throw new Error("Refusing to run review tests against IronTeal production.");

const anonKey = process.env.SUPABASE_PREVIEW_ANON_KEY;
const tokens = {
  anon: anonKey,
  reader: process.env.PREVIEW_READER_JWT,
  editor: process.env.PREVIEW_EDITOR_JWT,
  admin: process.env.PREVIEW_ADMIN_JWT
};
const adminId = JSON.parse(Buffer.from(tokens.admin.split(".")[1], "base64url").toString("utf8")).sub;
const marker = "review-phase-" + crypto.randomUUID();
const sourceUrl = "https://review-private.invalid/" + marker;
let storyId = null;
let sourceId = null;
let failures = 0;

function report(name, pass, detail = "") {
  console.log((pass ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
  if (!pass) failures++;
}
async function request(resource, role, options = {}) {
  return fetch(base + "/rest/v1/" + resource, {
    ...options,
    headers: {
      apikey: anonKey,
      Authorization: "Bearer " + tokens[role],
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(options.method === "POST" ? { Prefer: "return=representation" } : {}),
      ...(options.headers || {})
    }
  });
}
async function rpc(name, role, args = {}) {
  return request("rpc/" + name, role, { method: "POST", body: JSON.stringify(args) });
}
async function expectSourceHidden(role) {
  const response = await request("story_editorial_sources?select=id,source_url&id=eq." + sourceId, role);
  if ([401, 403].includes(response.status)) {
    report(role + " cannot read private source URL", true, "HTTP " + response.status);
    return;
  }
  if (!response.ok) {
    report(role + " source request has expected response", false, "HTTP " + response.status);
    return;
  }
  const rows = await response.json();
  report(role + " cannot read private source URL", rows.length === 0, rows.length + " row(s)");
}
async function expectSourceVisible(role) {
  const response = await request("story_editorial_sources?select=id,source_url&id=eq." + sourceId, role);
  const rows = response.ok ? await response.json() : null;
  report(role + " can read private source URL", response.ok && Array.isArray(rows) &&
    rows.length === 1 && rows[0].source_url === sourceUrl,
    response.ok ? (rows?.length || 0) + " row(s)" : "HTTP " + response.status);
}

try {
  const created = await request("stories?select=id", "admin", {
    method: "POST",
    body: JSON.stringify({
      author_id: adminId,
      author_name: "Preview review test",
      title: "Temporary review-phase fixture " + marker,
      dek: "Disposable local review-only test.",
      body: "PRIVATE WORKING COPY " + marker + " " + sourceUrl,
      category: "World",
      status: "submitted"
    })
  });
  if (!created.ok) throw new Error("Could not create local story fixture (HTTP " + created.status + "): " + await created.text());
  storyId = (await created.json())?.[0]?.id;
  if (!storyId) throw new Error("Story fixture insert returned no ID.");

  const source = await request("story_editorial_sources?select=id", "editor", {
    method: "POST",
    body: JSON.stringify({
      story_id: storyId,
      source_url: sourceUrl,
      source_title: "Private source fixture",
      source_type: "internal_reporting",
      verification_note: "Disposable local review-only test."
    })
  });
  if (!source.ok) throw new Error("Could not create private source fixture (HTTP " + source.status + "): " + await source.text());
  sourceId = (await source.json())?.[0]?.id;
  if (!sourceId) throw new Error("Source fixture insert returned no ID.");

  // This phase is intentionally review-only: it must not change legacy table privileges.
  for (const role of ["anon", "reader"]) {
    const body = await request("stories?select=id,body&limit=1", role);
    report(role + " legacy body SELECT privilege remains unchanged before cutover",
      body.ok, "HTTP " + body.status);
  }

  await expectSourceHidden("anon");
  await expectSourceHidden("reader");
  await expectSourceVisible("editor");
  await expectSourceVisible("admin");

  const anonWorking = await rpc("get_author_story_working_copy", "anon", { p_story_id: storyId });
  report("anon cannot execute working-copy RPC", [401, 403].includes(anonWorking.status), "HTTP " + anonWorking.status);
  const readerWorking = await rpc("get_author_story_working_copy", "reader", { p_story_id: storyId });
  const readerRows = readerWorking.ok ? await readerWorking.json() : null;
  report("ordinary reader receives no working-copy rows",
    readerWorking.ok && Array.isArray(readerRows) && readerRows.length === 0,
    readerWorking.ok ? readerRows.length + " row(s)" : "HTTP " + readerWorking.status);

  for (const role of ["editor", "admin"]) {
    const working = await rpc("get_author_story_working_copy", role, { p_story_id: storyId });
    const rows = working.ok ? await working.json() : null;
    report(role + " can retrieve working copy through role-checked RPC",
      working.ok && Array.isArray(rows) && rows.length === 1 && String(rows[0].body).includes(marker),
      working.ok ? rows.length + " row(s)" : "HTTP " + working.status);

    const sourceList = await rpc("get_editorial_source_story_list", role);
    const listRows = sourceList.ok ? await sourceList.json() : null;
    report(role + " can load source-review story queue",
      sourceList.ok && Array.isArray(listRows) && listRows.some((row) => row.id === storyId),
      sourceList.ok ? listRows.length + " row(s)" : "HTTP " + sourceList.status);
  }

  const readerList = await rpc("get_editorial_source_story_list", "reader");
  const readerListRows = readerList.ok ? await readerList.json() : null;
  report("ordinary reader receives no source-review queue rows",
    readerList.ok && Array.isArray(readerListRows) && readerListRows.length === 0,
    readerList.ok ? readerListRows.length + " row(s)" : "HTTP " + readerList.status);

  const publicResult = await rpc("get_public_story_content", "anon", { p_story_id: storyId });
  const publicRows = publicResult.ok ? await publicResult.json() : null;
  report("unreviewed story is not returned by public reader RPC",
    publicResult.ok && Array.isArray(publicRows) && publicRows.length === 0,
    publicResult.ok ? publicRows.length + " row(s)" : "HTTP " + publicResult.status);
} finally {
  if (sourceId) {
    const deleted = await request("story_editorial_sources?id=eq." + sourceId, "editor", { method: "DELETE" });
    if (!deleted.ok) throw new Error("Could not clean up local source fixture (HTTP " + deleted.status + ")");
  }
  if (storyId) {
    const deleted = await request("stories?id=eq." + storyId, "admin", { method: "DELETE" });
    if (!deleted.ok) throw new Error("Could not clean up local story fixture (HTTP " + deleted.status + ")");
  }
}

if (failures) {
  console.error(failures + " review-only access-control assertion(s) failed.");
  process.exitCode = 1;
} else {
  console.log("All review-only RPC and RLS checks passed. Public permissions remain unchanged; this is not the final privacy cutover.");
}
