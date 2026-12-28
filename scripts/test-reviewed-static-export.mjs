#!/usr/bin/env node
// End-to-end test of the public static exporter against disposable local Supabase.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const base = (process.env.SUPABASE_PREVIEW_URL || "").replace(/\/$/, "");
const anonKey = process.env.SUPABASE_PREVIEW_ANON_KEY;
const adminJwt = process.env.PREVIEW_ADMIN_JWT;
const editorJwt = process.env.PREVIEW_EDITOR_JWT;
if (!base || !anonKey || !adminJwt || !editorJwt) {
  throw new Error("The local Supabase URL, anon key and admin/editor JWTs are required.");
}
if (/cdfxfyfaienxromeokxw/.test(base)) {
  throw new Error("Refusing to run the static export test against IronTeal production.");
}

const adminId = JSON.parse(Buffer.from(adminJwt.split(".")[1], "base64url").toString("utf8")).sub;
const marker = "static-export-" + randomUUID();
const sourceUrl = "https://private-source.invalid/" + marker;
const imageSourceUrl = "https://private-image-source.invalid/" + marker;
const approvedBody = "Approved reader-safe story text. The reporting remains intact and source links are private.";
const approvedCredit = "Photo: Example Photographer / CC BY 4.0";
let storyId = null;
const sourceIds = [];

async function request(resource, jwt, options = {}) {
  const response = await fetch(base + "/rest/v1/" + resource, {
    ...options,
    headers: {
      apikey: anonKey,
      Authorization: "Bearer " + jwt,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(options.method === "POST" ? { Prefer: "return=representation" } : {}),
      ...(options.headers || {})
    }
  });
  // Consume the response exactly once; retain parsed data and raw text.
  const responseText = await response.text();
  let data = null;
  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch {
      data = null;
    }
  }
  return { ok: response.ok, status: response.status, text: responseText, data };
}

function runExporter() {
  execFileSync(process.execPath, [path.resolve("scripts/export-stories.js")], {
    stdio: "inherit",
    env: {
      ...process.env,
      SUPABASE_EXPORT_URL: base,
      SUPABASE_EXPORT_ANON_KEY: anonKey,
      SITE_BASE_URL: "https://ironteal.pages.dev"
    }
  });
  execFileSync(process.execPath, [path.resolve("scripts/audit-static-story-source-urls.mjs")], {
    stdio: "inherit",
    env: process.env
  });
}

try {
  const created = await request("stories?select=id", adminJwt, {
    method: "POST",
    body: JSON.stringify({
      author_id: adminId,
      author_name: "Preview privacy test",
      title: "Temporary static export fixture " + marker,
      dek: "A disposable story used to verify safe static export.",
      body: "The working copy contains reporting.\n\n## Sources\n1. Private research record " + sourceUrl,
      category: "World",
      status: "submitted"
    })
  });
  if (!created.ok) throw new Error("Admin could not create the disposable story: " + created.text);
  storyId = (created.data)?.[0]?.id;
  assert.ok(storyId, "Story insert returned no ID.");

  const publish = await request("stories?id=eq." + storyId, adminJwt, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ status: "published", published_at: new Date().toISOString() })
  });
  if (!publish.ok) throw new Error("Admin could not publish the disposable test story: " + publish.text);

  const source = await request("story_editorial_sources?select=id", editorJwt, {
    method: "POST",
    body: JSON.stringify({
      story_id: storyId,
      source_url: sourceUrl,
      source_title: "Private research source",
      source_type: "background_research",
      verification_note: "Disposable local export test."
    })
  });
  if (!source.ok) throw new Error("Editor could not create the private source: " + source.text);
  sourceIds.push(...(source.data).map((row) => row.id));

  const image = await request("story_editorial_sources?select=id", editorJwt, {
    method: "POST",
    body: JSON.stringify({
      story_id: storyId,
      source_url: imageSourceUrl,
      source_title: "Private image licence record",
      source_type: "image_credit",
      verification_note: "Disposable local export test.",
      public_credit_text: approvedCredit,
      credit_is_public: true
    })
  });
  if (!image.ok) throw new Error("Editor could not create the image-credit source: " + image.text);
  sourceIds.push(...(image.data).map((row) => row.id));

  // An unreviewed published story must export as a safe holding page.
  runExporter();
  let pagePath = path.resolve("stories", storyId + ".html");
  let page = fs.readFileSync(pagePath, "utf8");
  assert.match(page, /awaiting its human source-privacy review/i);
  assert.ok(!page.includes(sourceUrl), "Unreviewed static page leaked a private source URL.");
  assert.ok(!page.includes(imageSourceUrl), "Unreviewed static page leaked a private image-source URL.");

  // Only the explicitly approved, URL-free reader body and approved credit text
  // may appear after a human review marker is set.
  const reviewed = await request("stories?id=eq." + storyId, adminJwt, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      public_body: approvedBody,
      source_privacy_reviewed_at: new Date().toISOString(),
      source_privacy_reviewed_by: adminId
    })
  });
  if (!reviewed.ok) throw new Error("Could not mark the disposable story reviewed: " + reviewed.text);

  runExporter();
  page = fs.readFileSync(pagePath, "utf8");
  assert.ok(page.includes(approvedBody), "Reviewed public body was not exported.");
  assert.ok(page.includes(approvedCredit), "Approved text-only image credit was not exported.");
  assert.ok(!page.includes(sourceUrl), "Reviewed static page leaked a private source URL.");
  assert.ok(!page.includes(imageSourceUrl), "Reviewed static page leaked a private image-source URL.");
  const feed = fs.readFileSync(path.resolve("feed.xml"), "utf8");
  assert.ok(!feed.includes(sourceUrl) && !feed.includes(imageSourceUrl), "RSS feed leaked a private source URL.");
  console.log("PASS: static exporter hides unreviewed working copies, publishes reviewed body/credit text only, and passes the static URL audit.");
} finally {
  for (const sourceId of sourceIds) {
    const deleted = await request("story_editorial_sources?id=eq." + sourceId, editorJwt, { method: "DELETE" });
    if (!deleted.ok) throw new Error("Could not clean up temporary source record " + sourceId + " (HTTP " + deleted.status + ")");
  }
  if (storyId) {
    const deleted = await request("stories?id=eq." + storyId, adminJwt, { method: "DELETE" });
    if (!deleted.ok) throw new Error("Could not clean up temporary story " + storyId + " (HTTP " + deleted.status + ")");
  }
}
