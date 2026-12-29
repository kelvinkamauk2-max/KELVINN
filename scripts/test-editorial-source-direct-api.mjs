#!/usr/bin/env node
// Read-only direct Supabase REST checks. Uses only the public anon key from the
// deployed static config. Never writes records or attempts authenticated access.
const site = (process.env.SITE_URL || "https://ironteal.pages.dev").replace(/\/$/, "");
const configResponse = await fetch(site + "/supabase-config.js", { redirect: "follow" });
if (!configResponse.ok) throw new Error("Could not fetch public Supabase config from " + site);
const config = await configResponse.text();
const urlMatch = config.match(/SUPABASE_URL\s*=\s*["']([^"']+)["']/);
const keyMatch = config.match(/SUPABASE_ANON_KEY\s*=\s*["']([^"']+)["']/);
if (!urlMatch || !keyMatch) throw new Error("Public Supabase URL or anon key was not found in site config.");
const base = urlMatch[1].replace(/\/$/, "");
const anonKey = keyMatch[1];
const headers = { apikey: anonKey, Authorization: "Bearer " + anonKey, Accept: "application/json" };
let failed = 0;
function report(name, pass, detail) {
  console.log((pass ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
  if (!pass) failed++;
}

// The source register must not be readable through the anonymous REST role.
const privateSources = await fetch(base + "/rest/v1/story_editorial_sources?select=id&limit=1", { headers });
report("anonymous direct access to editorial source register is denied",
  privateSources.status === 401 || privateSources.status === 403,
  "HTTP " + privateSources.status);

// The legacy stories table must not expose the working editorial body to anon.
// This is intentionally a release-blocking assertion, not a tolerated warning.
const storiesResponse = await fetch(base + "/rest/v1/stories?select=id,body,status&status=eq.published&limit=1", { headers });
let firstStory = null;
if (!storiesResponse.ok) {
  report("anonymous direct access to working story bodies is denied", true, "HTTP " + storiesResponse.status);
} else {
  const rows = await storiesResponse.json();
  firstStory = rows[0] || null;
  report("anonymous direct access to working story bodies is denied",
    !firstStory || firstStory.body == null,
    firstStory ? "published story body is still returned by the legacy REST table" : "no published row/body returned");
}

if (firstStory && firstStory.id) {
  const safeResponse = await fetch(base + "/rest/v1/rpc/get_public_story_content", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ p_story_id: firstStory.id })
  });
  if (!safeResponse.ok) {
    report("reviewed public-story RPC is callable by anonymous readers", false, "HTTP " + safeResponse.status);
  } else {
    const safeRows = await safeResponse.json();
    report("unreviewed story fails closed in public-story RPC",
      Array.isArray(safeRows) && safeRows.length === 0,
      Array.isArray(safeRows) ? safeRows.length + " row(s) returned" : "unexpected RPC response shape");
  }
}
if (failed) {
  console.error(failed + " direct Supabase access check(s) failed.");
  process.exitCode = 1;
} else {
  console.log("All direct Supabase access checks passed.");
}