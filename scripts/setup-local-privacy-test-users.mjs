#!/usr/bin/env node
// Creates disposable local Supabase identities for the isolated GitHub Actions test stack.
import { appendFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const apiUrl = process.env.API_URL;
const anonKey = process.env.ANON_KEY;
const serviceKey = process.env.SERVICE_ROLE_KEY;
if (!apiUrl || !anonKey || !serviceKey) throw new Error("Local Supabase API_URL, ANON_KEY and SERVICE_ROLE_KEY are required.");

const password = "Preview-" + randomUUID() + "-Aa9!";
const marker = randomUUID().slice(0, 8);
const users = {};
async function call(path, key, token, options = {}) {
  const response = await fetch(apiUrl + path, {
    ...options,
    headers: {
      apikey: key,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const body = await response.text();
  if (!response.ok) throw new Error(path + " returned HTTP " + response.status + ": " + body.slice(0, 500));
  return body ? JSON.parse(body) : null;
}
for (const [role, profileRole] of [["admin","admin"],["editor","editor"],["reader","journalist"]]) {
  const email = role + "-" + marker + "@example.test";
  const created = await call("/auth/v1/admin/users", serviceKey, serviceKey, {
    method: "POST",
    body: JSON.stringify({ email, password, email_confirm: true })
  });
  const userId = created.id;
  if (!userId) throw new Error("Auth did not return an ID for " + role);
  await call("/rest/v1/profiles?id=eq." + userId, serviceKey, serviceKey, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ role: profileRole, account_status: "approved" })
  });
  const session = await call("/auth/v1/token?grant_type=password", anonKey, anonKey, {
    method: "POST",
    body: JSON.stringify({ email, password })
  });
  if (!session.access_token) throw new Error("Auth did not return a JWT for " + role);
  users[role] = session.access_token;
}
const envFile = process.env.GITHUB_ENV;
if (!envFile) throw new Error("GITHUB_ENV is required.");
const values = {
  SUPABASE_PREVIEW_URL: apiUrl,
  SUPABASE_PREVIEW_ANON_KEY: anonKey,
  PREVIEW_EDITOR_JWT: users.editor,
  PREVIEW_READER_JWT: users.reader,
  PREVIEW_ADMIN_JWT: users.admin,
  CONFIRM_PREVIEW_ONLY: "YES"
};
await appendFile(envFile, Object.entries(values).map(([key,value]) => key + "=" + value).join("\n") + "\n");
console.log("Created disposable local admin, editor and reader accounts; credentials were passed to later steps without printing them.");
