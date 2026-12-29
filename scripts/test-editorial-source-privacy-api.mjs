#!/usr/bin/env node
// Full preview-only Supabase access-control test. Creates disposable fixtures,
// exercises direct REST and role-checked RPCs, then removes every fixture.
const required = [
  "SUPABASE_PREVIEW_URL", "SUPABASE_PREVIEW_ANON_KEY",
  "PREVIEW_EDITOR_JWT", "PREVIEW_READER_JWT", "PREVIEW_ADMIN_JWT",
  "CONFIRM_PREVIEW_ONLY"
];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) throw new Error("Preview access-control test requires: " + missing.join(", "));
const base = process.env.SUPABASE_PREVIEW_URL.replace(/\/$/, "");
if (process.env.CONFIRM_PREVIEW_ONLY !== "YES") throw new Error("Set CONFIRM_PREVIEW_ONLY=YES only for a disposable preview database.");
if (base === "https://cdfxfyfaienxromeokxw.supabase.co") throw new Error("Refusing to run preview tests against IronTeal production.");
const anonKey = process.env.SUPABASE_PREVIEW_ANON_KEY;
const tokens = {
  anon: anonKey,
  reader: process.env.PREVIEW_READER_JWT,
  editor: process.env.PREVIEW_EDITOR_JWT,
  admin: process.env.PREVIEW_ADMIN_JWT
};
const decodeSub = (jwt) => {
  const part = jwt.split(".")[1];
  if (!part) throw new Error("Invalid preview JWT.");
  return JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")).sub;
};
const adminId = decodeSub(tokens.admin);
const marker = "privacy-gate-" + crypto.randomUUID();
const sourceUrl = "https://privacy-test.invalid/" + marker;
let storyId = null;
let sourceId = null;
let failures = 0;
function report(name, pass, detail = "") {
  console.log((pass ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
  if (!pass) failures++;
}
async function request(path, role, options = {}) {
  const token = tokens[role];
  return fetch(base + "/rest/v1/" + path, {
    ...options,
    headers: {
      apikey: anonKey,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Accept: "application/json",
      Prefer: options.method === "POST" ? "return=representation" : "return=minimal",
      ...(options.headers || {})
    }
  });
}
async function rows(path, role) {
  const response = await request(path, role);
  if (!response.ok) throw new Error(role + " request " + path + " returned HTTP " + response.status);
  return response.json();
}
async function rpc(name, role, args) {
  return request("rpc/" + name, role, { method: "POST", body: JSON.stringify(args || {}) });
}
async function expectBodyDenied(role) {
  const response = await request("stories?select=id,body&limit=1", role);
  report(role + " cannot directly select stories.body", [401, 403].includes(response.status), "HTTP " + response.status);
}
async function expectPrivateSourceHidden(role) {
  const response = await request("story_editorial_sources?select=id,source_url&source_url=eq." + encodeURIComponent(sourceUrl), role);
  if ([401, 403].includes(response.status)) {
    report(role + " cannot read private source URL", true, "HTTP " + response.status);
    return;
  }
  if (!response.ok) {
    report(role + " private source request has expected response", false, "HTTP " + response.status);
    return;
  }
  const result = await response.json();
  report(role + " cannot read private source URL", result.length === 0, result.length + " row(s)");
}
async function expectPrivateSourceVisible(role) {
  const response = await request("story_editorial_sources?select=id,source_url&id=eq." + sourceId, role);
  const result = response.ok ? await response.json() : null;
  report(role + " can read private source URL", response.ok && Array.isArray(result) &&
    result.length === 1 && result[0].source_url === sourceUrl,
    response.ok ? (result?.length || 0) + " row(s)" : "HTTP " + response.status);
}
try {
  // Admin creates a disposable submitted story fixture owned by the admin test user.
  const created = await request("stories?select=id", "admin", {
    method: "POST",
    body: JSON.stringify({
      author_id: adminId,
      author_name: "Preview privacy test",
      title: "Temporary access-control fixture " + marker,
      dek: "Disposable preview-only record.",
      body: "PRIVATE WORKING COPY " + marker + " " + sourceUrl,
      category: "World",
      status: "submitted"
    })
  });
  if (!created.ok) throw new Error("Could not create temporary preview story (HTTP " + created.status + "): " + await created.text());
  const createdRows = await created.json();
  storyId = createdRows?.[0]?.id;
  if (!storyId) throw new Error("Preview story fixture insert returned no ID.");

  // Editor creates a temporary private source record for the story.
  const source = await request("story_editorial_sources?select=id", "editor", {
    method: "POST",
    body: JSON.stringify({
      story_id: storyId,
      source_url: sourceUrl,
      source_title: "Temporary access-control fixture",
      source_type: "internal_reporting",
      verification_note: "Disposable preview-only record."
    })
  });
  if (!source.ok) throw new Error("Editor fixture source insert failed (HTTP " + source.status + "): " + await source.text());
  sourceId = (await source.json())?.[0]?.id;
  if (!sourceId) throw new Error("Preview source fixture insert returned no ID.");

  // Public metadata remains readable; working copy columns are not.
  const publicMeta = await rows("stories?select=id,title&limit=1", "anon");
  report("anonymous public story metadata remains readable", Array.isArray(publicMeta));
  const readerMeta = await rows("stories?select=id,title&limit=1", "reader");
  report("authenticated reader public story metadata remains readable", Array.isArray(readerMeta));
  await expectBodyDenied("anon");
  await expectBodyDenied("reader");

  // Anonymous readers cannot call the private working-copy RPC; ordinary
  // authenticated readers can call it but must receive no row for another user.
  const anonWorking = await rpc("get_author_story_working_copy", "anon", { p_story_id: storyId });
  report("anonymous role cannot execute working-copy RPC", [401, 403].includes(anonWorking.status), "HTTP " + anonWorking.status);
  const readerWorking = await rpc("get_author_story_working_copy", "reader", { p_story_id: storyId });
  const readerWorkingRows = readerWorking.ok ? await readerWorking.json() : null;
  report("ordinary reader receives no working-copy rows", readerWorking.ok && Array.isArray(readerWorkingRows) && readerWorkingRows.length === 0,
    readerWorking.ok ? readerWorkingRows.length + " row(s)" : "HTTP " + readerWorking.status);

  for (const role of ["editor", "admin"]) {
    const working = await rpc("get_author_story_working_copy", role, { p_story_id: storyId });
    const data = working.ok ? await working.json() : null;
    report(role + " can retrieve working copy through protected RPC",
      working.ok && Array.isArray(data) && data.length === 1 && String(data[0].body).includes(marker),
      working.ok ? (data?.length || 0) + " row(s)" : "HTTP " + working.status);
    await expectPrivateSourceVisible(role);
  }
  await expectPrivateSourceHidden("anon");
  await expectPrivateSourceHidden("reader");

  const readerQueue = await rpc("get_editorial_queue", "reader", {});
  const readerQueueRows = readerQueue.ok ? await readerQueue.json() : null;
  report("ordinary reader cannot access editorial queue", readerQueue.ok && Array.isArray(readerQueueRows) && readerQueueRows.length === 0,
    readerQueue.ok ? readerQueueRows.length + " row(s)" : "HTTP " + readerQueue.status);
  for (const role of ["editor", "admin"]) {
    const queue = await rpc("get_editorial_queue", role, {});
    const data = queue.ok ? await queue.json() : null;
    report(role + " can access editorial queue", queue.ok && Array.isArray(data) && data.some((x) => x.id === storyId),
      queue.ok ? data.length + " row(s)" : "HTTP " + queue.status);
    const sourceList = await rpc("get_editorial_source_story_list", role, {});
    const sourceRows = sourceList.ok ? await sourceList.json() : null;
    report(role + " can access source-management story list",
      sourceList.ok && Array.isArray(sourceRows) && sourceRows.some((x) => x.id === storyId),
      sourceList.ok ? sourceRows.length + " row(s)" : "HTTP " + sourceList.status);
  }

  const safePublic = await rpc("get_public_story_content", "anon", { p_story_id: storyId });
  const safeRows = safePublic.ok ? await safePublic.json() : null;
  report("unreviewed story is not returned by public reader RPC",
    safePublic.ok && Array.isArray(safeRows) && safeRows.length === 0,
    safePublic.ok ? safeRows.length + " row(s)" : "HTTP " + safePublic.status);
} finally {
  if (sourceId) {
    const deletedSource = await request("story_editorial_sources?id=eq." + sourceId, "editor", { method: "DELETE" });
    if (!deletedSource.ok) throw new Error("Could not clean up temporary source fixture (HTTP " + deletedSource.status + ")");
  }
  if (storyId) {
    const deletedStory = await request("stories?id=eq." + storyId, "admin", { method: "DELETE" });
    if (!deletedStory.ok) throw new Error("Could not clean up temporary story fixture (HTTP " + deletedStory.status + ")");
  }
}
if (failures) {
  console.error(failures + " preview access-control assertion(s) failed.");
  process.exitCode = 1;
} else {
  console.log("All preview direct-API access-control checks passed.");
}
