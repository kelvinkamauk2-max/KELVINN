#!/usr/bin/env node
// Preview-only API authorization test. Requires a disposable preview project,
// a test story UUID, and short-lived JWTs for reader/editor/admin test accounts.
// Never point this script at production.
const required = ["SUPABASE_PREVIEW_URL", "SUPABASE_PREVIEW_ANON_KEY", "PREVIEW_TEST_STORY_ID", "PREVIEW_EDITOR_JWT", "PREVIEW_READER_JWT", "PREVIEW_ADMIN_JWT", "CONFIRM_PREVIEW_ONLY"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.log("SKIP preview API authorization test; missing: " + missing.join(", "));
  process.exit(0);
}
const base = process.env.SUPABASE_PREVIEW_URL.replace(/\\/$/, "");
if (process.env.CONFIRM_PREVIEW_ONLY !== "YES") throw new Error("Set CONFIRM_PREVIEW_ONLY=YES only after verifying this is a disposable preview project.");
if (base === "https://cdfxfyfaienxromeokxw.supabase.co") throw new Error("Refusing to run preview tests against IronTeal production.");
const anonKey = process.env.SUPABASE_PREVIEW_ANON_KEY;
const storyId = process.env.PREVIEW_TEST_STORY_ID;
const marker = "privacy-test-" + crypto.randomUUID();
const sourceUrl = "https://privacy-test.invalid/" + marker;

async function request(path, token, options = {}) {
  return fetch(base + "/rest/v1/" + path, {
    ...options,
    headers: {
      apikey: anonKey,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Prefer: options.method === "POST" ? "return=representation" : "return=minimal",
      ...(options.headers || {}),
    },
  });
}
async function assertHidden(label, token) {
  const query = "story_editorial_sources?select=id,source_url&source_url=eq." + encodeURIComponent(sourceUrl);
  const response = await request(query, token);
  if (response.status === 401 || response.status === 403) return;
  if (!response.ok) throw new Error(label + " received unexpected HTTP " + response.status);
  const rows = await response.json();
  if (rows.length !== 0) throw new Error(label + " can read a private editorial source URL");
}
async function assertVisible(label, token, id) {
  const query = "story_editorial_sources?select=id,source_url&id=eq." + id;
  const response = await request(query, token);
  if (!response.ok) throw new Error(label + " could not read source record (HTTP " + response.status + ")");
  const rows = await response.json();
  if (rows.length !== 1 || rows[0].source_url !== sourceUrl) {
    throw new Error(label + " did not receive the expected private source record");
  }
}

let createdId = null;
try {
  const created = await request("story_editorial_sources?select=id", process.env.PREVIEW_EDITOR_JWT, {
    method: "POST",
    body: JSON.stringify({
      story_id: storyId,
      source_url: sourceUrl,
      source_title: "Automated privacy authorization fixture",
      source_type: "internal_reporting",
      verification_note: "Temporary test record; safe to delete.",
    }),
  });
  if (!created.ok) throw new Error("Editor fixture insert failed (HTTP " + created.status + "): " + await created.text());
  const rows = await created.json();
  createdId = rows?.[0]?.id;
  if (!createdId) throw new Error("Editor fixture insert returned no record id.");

  await assertHidden("Anonymous role", anonKey);
  await assertHidden("Ordinary reader role", process.env.PREVIEW_READER_JWT);
  await assertVisible("Editor role", process.env.PREVIEW_EDITOR_JWT, createdId);
  await assertVisible("Administrator role", process.env.PREVIEW_ADMIN_JWT, createdId);
  console.log("PASS preview API authorization: anon/reader denied; editor/admin allowed.");
} finally {
  if (createdId) {
    const cleanup = await request("story_editorial_sources?id=eq." + createdId, process.env.PREVIEW_EDITOR_JWT, { method: "DELETE" });
    if (!cleanup.ok) throw new Error("Could not remove temporary preview fixture (HTTP " + cleanup.status + ")");
  }
}
