import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "https://ironteal.pages.dev",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

async function requireAdmin(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Administrator sign-in is required");
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false },
  });
  const { data: { user }, error } = await userClient.auth.getUser(token);
  if (error || !user) throw new Error("Invalid administrator session");
  const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profileError || profile?.role !== "admin") throw new Error("Administrator access is required");
  return user;
}

function providerConfig() {
  const apiKey = Deno.env.get("BENCHMARK_API_KEY") || "";
  const base = Deno.env.get("BENCHMARK_API_BASE_URL") || "";
  const structureId = Deno.env.get("BENCHMARK_CONTACT_STRUCTURE_ID") || "";
  const listId = Deno.env.get("BENCHMARK_LIST_ID") || "";
  let validBase = false;
  try {
    const parsed = new URL(base);
    validBase = parsed.protocol === "https:" && /^api-[a-z0-9-]+\.benchmarkemail\.io$/i.test(parsed.hostname) && parsed.pathname === "/" && !parsed.search && !parsed.hash;
  } catch (_) { /* invalid or missing base URL */ }
  return {
    apiKey, base: base.replace(/\/+$/, ""), structureId, listId, validBase,
    missing: [
      !apiKey ? "BENCHMARK_API_KEY" : "",
      !validBase ? "BENCHMARK_API_BASE_URL" : "",
      !structureId ? "BENCHMARK_CONTACT_STRUCTURE_ID" : "",
      !listId ? "BENCHMARK_LIST_ID" : "",
    ].filter(Boolean),
  };
}

async function providerRequest(path: string, init: RequestInit = {}) {
  const cfg = providerConfig();
  if (cfg.missing.length) throw new Error("Benchmark is not configured. Missing: " + cfg.missing.join(", "));
  const response = await fetch(cfg.base + path, {
    ...init,
    headers: {
      "X-API-Key": cfg.apiKey,
      "User-Agent": "IronTealNewsletter/1.0",
      "Accept": "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(20000),
  });
  const raw = await response.text();
  let data: any = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch (_) { data = { raw: raw.slice(0, 500) }; }
  if (!response.ok) {
    const message = data?.message || data?.error || ("HTTP " + response.status);
    throw new Error("Benchmark " + response.status + ": " + String(message).slice(0, 400));
  }
  return data;
}

async function findContact(email: string, structureId: string) {
  const data = await providerRequest("/api/contact/search", {
    method: "POST",
    body: JSON.stringify({
      contactStructureId: structureId,
      page: 1,
      pageSize: 2,
      source: ["_id", "key", "contactStatus", "contactSubStatus"],
      contactSpecification: {
        filters: [{ criterias: [{ columnToFilter: "KEY", operator: "EQ", values: [email] }] }],
      },
    }),
  });
  return Array.isArray(data.contacts) ? data.contacts[0] || null : null;
}

function contactFields(structure: any, subscriber: any) {
  const fields: any[] = [];
  const firstName = (structure.fields || []).find((field: any) => field.predefinedField === "firstName");
  if (firstName?._id && subscriber.first_name) fields.push({ _id: firstName._id, value: subscriber.first_name });
  return fields;
}

async function loadProviderSetup(cfg: ReturnType<typeof providerConfig>) {
  const structures = await providerRequest("/api/contact-structure");
  const selected = Array.isArray(structures) ? structures.find((x: any) => x._id === cfg.structureId) : null;
  if (!selected) throw new Error("Configured Benchmark contact structure was not found. Check BENCHMARK_CONTACT_STRUCTURE_ID.");
  const listResponse = await providerRequest("/api/contact-structure/" + encodeURIComponent(cfg.structureId) + "/lists/all");
  const lists = Array.isArray(listResponse) ? listResponse : (Array.isArray(listResponse.lists) ? listResponse.lists : []);
  const selectedList = lists.find((x: any) => x._id === cfg.listId);
  if (!selectedList) throw new Error("Configured Benchmark list was not found. Check BENCHMARK_LIST_ID.");
  return {
    structure: selected,
    structureLabel: selected.label || "Configured contact structure",
    listLabel: selectedList.name || selectedList.label || "Configured list",
    listCount: lists.length,
  };
}

async function syncSubscribers(offset: number, limit: number) {
  const cfg = providerConfig();
  const setup = await loadProviderSetup(cfg);
  const { data, error } = await admin.from("newsletter_subscribers")
    .select("id,email,first_name,status,consent_at,consent_source,token")
    .eq("status", "subscribed")
    .not("consent_at", "is", null)
    .not("consent_source", "is", null)
    .not("token", "is", null)
    .order("created_at", { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) throw error;
  let created = 0, alreadyPresent = 0, skipped = 0;
  const errors: string[] = [];
  for (const subscriber of data || []) {
    if (!subscriber.consent_at || !String(subscriber.consent_source || "").trim() || !subscriber.token) { skipped++; continue; }
    try {
      const existing = await findContact(subscriber.email, cfg.structureId);
      if (existing) {
        alreadyPresent++;
        continue;
      }
      const fields = contactFields(setup.structure, subscriber);
      const payload: any = {
        key: subscriber.email,
        contactStructureId: cfg.structureId,
        fields,
        lists: [{ _id: cfg.listId }],
      };
      await providerRequest("/api/contact", { method: "POST", body: JSON.stringify(payload) });
      created++;
    } catch (e) {
      errors.push(subscriber.email + ": " + (e instanceof Error ? e.message : String(e)).slice(0, 220));
    }
  }
  return { processed: (data || []).length, created, alreadyPresent, skipped, offset, nextOffset: offset + (data || []).length, hasMore: (data || []).length === limit, errors: errors.slice(0, 5), list: setup.listLabel };
}

async function syncUnsubscribes(offset: number, limit: number) {
  const cfg = providerConfig();
  await loadProviderSetup(cfg);
  const { data, error } = await admin.from("newsletter_subscribers")
    .select("id,email,status")
    .eq("status", "unsubscribed")
    .order("created_at", { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) throw error;
  let suppressed = 0, alreadyInactive = 0, notFound = 0;
  const errors: string[] = [];
  for (const subscriber of data || []) {
    try {
      const existing = await findContact(subscriber.email, cfg.structureId);
      if (!existing) { notFound++; continue; }
      if (existing.contactStatus !== "Active") { alreadyInactive++; continue; }
      await providerRequest("/api/contact/" + encodeURIComponent(existing._id), {
        method: "PATCH",
        body: JSON.stringify({ status: { primary: "Inactive", secondary: "Unsubscribe" } }),
      });
      suppressed++;
    } catch (e) {
      errors.push(subscriber.email + ": " + (e instanceof Error ? e.message : String(e)).slice(0, 220));
    }
  }
  return { processed: (data || []).length, suppressed, alreadyInactive, notFound, offset, nextOffset: offset + (data || []).length, hasMore: (data || []).length === limit, errors: errors.slice(0, 5) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    await requireAdmin(req);
    const input = await req.json();
    const cfg = providerConfig();
    if (input.action === "status") {
      if (cfg.missing.length) return reply({ connected: false, missing: cfg.missing, note: "Add the listed values as Supabase Edge Function secrets. The API key is never returned to the browser." });
      const setup = await loadProviderSetup(cfg);
      return reply({ connected: true, provider: "Benchmark Email", contactStructure: setup.structureLabel, list: setup.listLabel, availableLists: setup.listCount, sending: "Final campaign design, test sending, scheduling and delivery remain in the Benchmark web app." });
    }
    if (input.action !== "sync_subscribers" && input.action !== "sync_unsubscribes") return reply({ error: "Invalid action" }, 400);
    const offset = Number.isInteger(input.offset) ? Math.max(0, Math.min(input.offset, 1000000)) : 0;
    const limit = Number.isInteger(input.limit) ? Math.max(1, Math.min(input.limit, 25)) : 25;
    const result = input.action === "sync_subscribers" ? await syncSubscribers(offset, limit) : await syncUnsubscribes(offset, limit);
    return reply({ ok: true, action: input.action, ...result });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return reply({ error: message }, /administrator|session/i.test(message) ? 401 : 500);
  }
});
