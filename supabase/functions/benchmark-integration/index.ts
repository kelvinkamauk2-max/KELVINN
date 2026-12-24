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
    missingCredentials: [
      !apiKey ? "BENCHMARK_API_KEY" : "",
      !validBase ? "BENCHMARK_API_BASE_URL" : "",
    ].filter(Boolean),
    missingTargets: [
      !structureId ? "BENCHMARK_CONTACT_STRUCTURE_ID" : "",
      !listId ? "BENCHMARK_LIST_ID" : "",
    ].filter(Boolean),
  };
}

async function providerRequest(path: string, init: RequestInit = {}) {
  const cfg = providerConfig();
  if (cfg.missingCredentials.length) throw new Error("Benchmark credentials are not configured. Missing: " + cfg.missingCredentials.join(", "));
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

function responseRows(value: any, keys: string[]) {
  if (Array.isArray(value)) return value;
  for (const key of keys) if (Array.isArray(value?.[key])) return value[key];
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.Response?.Data)) return value.Response.Data;
  return [];
}

async function loadProviderSetup(cfg: ReturnType<typeof providerConfig>) {
  const structureResponse = await providerRequest("/api/contact-structure");
  const structureRows = responseRows(structureResponse, ["structures", "contactStructures"]);
  if (!structureRows.length) throw new Error("Benchmark credentials are valid, but no contact structures were returned. Check Contacts Read permission and account setup.");

  // Always inspect every contact structure during discovery. A previously saved
  // structure ID must not hide a named list that belongs to another structure.
  const structures = structureRows;
  if (cfg.structureId && !structureRows.some((x: any) => String(x._id) === cfg.structureId)) {
    console.warn("Configured contact structure was not returned; continuing full list discovery.");
  }

  const discoveredLists: Array<{ id: string; name: string; structureId: string; structureLabel: string }> = [];
  const structureDetails: any[] = [];
  const listDiscoveryDiagnostics: Array<{ structureId: string; responseType: string; responseKeys: string[]; rowCount: number; sampleRowKeys: string[] }> = [];
  for (const structure of structures) {
    const response = await providerRequest("/api/contact-structure/" + encodeURIComponent(structure._id) + "/lists/all");
    const lists = responseRows(response, ["lists", "items", "records"]);
    const label = structure.label || structure.name || "Contact structure";
    const sample = lists[0] && typeof lists[0] === "object" ? lists[0] : null;
    listDiscoveryDiagnostics.push({
      structureId: String(structure._id),
      responseType: Array.isArray(response) ? "array" : typeof response,
      responseKeys: response && typeof response === "object" && !Array.isArray(response) ? Object.keys(response).slice(0, 20) : [],
      rowCount: lists.length,
      sampleRowKeys: sample ? Object.keys(sample).slice(0, 20) : [],
    });
    structureDetails.push({ structure, lists });
    for (const list of lists) {
      const id = list?._id ?? list?.id ?? list?.listId ?? list?.list_id;
      if (id) discoveredLists.push({
        id: String(id),
        name: String(list.name || list.label || list.listName || list.list_name || "Unnamed list"),
        structureId: String(structure._id),
        structureLabel: label,
      });
    }
  }
  if (!discoveredLists.length) {
    const diagnostics = listDiscoveryDiagnostics.map((x) =>
      "structure " + x.structureId + ": " + x.responseType +
      " keys=[" + x.responseKeys.join(",") + "] rows=" + x.rowCount +
      " sampleKeys=[" + x.sampleRowKeys.join(",") + "]"
    ).join("; ");
    throw new Error("Benchmark returned no recognisable contact lists. Read-only response diagnostics: " + diagnostics.slice(0, 900));
  }

  const chosenList = cfg.listId
    ? discoveredLists.find((x) => x.id === cfg.listId)
    : discoveredLists.find((x) => x.name.trim().toLowerCase() === "ironteal newsletter");
  if (cfg.listId && !chosenList) throw new Error("Configured Benchmark list was not found in the selected contact structure(s). Check BENCHMARK_LIST_ID and BENCHMARK_CONTACT_STRUCTURE_ID.");

  const chosenStructure = chosenList
    ? structureDetails.find((x) => String(x.structure._id) === chosenList.structureId)?.structure
    : (structureRows.find((x: any) => String(x._id) === cfg.structureId)
      || structureRows.find((x: any) => x.keyType === "email")
      || structureRows[0]);
  if (!chosenStructure) throw new Error("Benchmark did not return a usable contact structure.");

  const chosenStructureLists = discoveredLists.filter((x) => x.structureId === String(chosenStructure._id));
  const selectedList = chosenList || null;
  return {
    structure: chosenStructure,
    structureId: String(chosenStructure._id),
    structureLabel: chosenStructure.label || chosenStructure.name || "Configured contact structure",
    list: selectedList,
    listId: selectedList?.id || "",
    listLabel: selectedList?.name || "IronTeal Newsletter not found",
    listCount: discoveredLists.length,
    listOptions: discoveredLists.map((x) => ({ id: x.id, name: x.name, structureId: x.structureId, structure: x.structureLabel })),
    structureOptions: structureRows.map((x: any) => ({ id: String(x._id), name: x.label || x.name || "Contact structure" })),
  };
}
async function syncSubscribers(offset: number, limit: number) {
  const cfg = providerConfig();
  if (cfg.missingCredentials.length || cfg.missingTargets.length) throw new Error("Benchmark sync is blocked until API credentials, contact structure ID and list ID are configured.");
  const setup = await loadProviderSetup(cfg);
  if (!setup.listId) throw new Error("The configured Benchmark list could not be verified. Subscriber sync is blocked.");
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
      const existing = await findContact(subscriber.email, setup.structureId);
      if (existing) {
        alreadyPresent++;
        continue;
      }
      const fields = contactFields(setup.structure, subscriber);
      const payload: any = {
        key: subscriber.email,
        contactStructureId: setup.structureId,
        fields,
        lists: [{ _id: setup.listId }],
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
  if (cfg.missingCredentials.length || cfg.missingTargets.length) throw new Error("Benchmark unsubscribe sync is blocked until API credentials, contact structure ID and list ID are configured.");
  const setup = await loadProviderSetup(cfg);
  if (!setup.listId) throw new Error("The configured Benchmark list could not be verified. Unsubscribe sync is blocked.");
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
      const existing = await findContact(subscriber.email, setup.structureId);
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
  let requestedAction = "";
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    await requireAdmin(req);
    const input = await req.json();
    requestedAction = String(input.action || "");
    const cfg = providerConfig();
    if (input.action === "status") {
      if (cfg.missingCredentials.length) return reply({ connected: false, missing: cfg.missingCredentials, note: "Add the API key and base URL as Supabase Edge Function secrets. The API key is never returned to the browser." });
      const setup = await loadProviderSetup(cfg);
      const setupRequired = cfg.missingTargets.length > 0 || !setup.listId;
      return reply({
        connected: !setupRequired,
        credentialsValid: true,
        setupRequired,
        missing: setupRequired ? cfg.missingTargets : [],
        discovered: { contactStructureId: setup.structureId, listId: setup.listId },
        listOptions: setup.listOptions,
        provider: "Benchmark Email",
        contactStructure: setup.structureLabel,
        list: setup.listLabel,
        availableLists: setup.listCount,
        note: setupRequired ? "Credentials verified. Add the discovered structure/list IDs as Supabase Edge Function secrets, then check the connection again." : "",
        sending: "Final campaign design, test sending, scheduling and delivery remain in the Benchmark web app."
      });
    }
    if (input.action !== "sync_subscribers" && input.action !== "sync_unsubscribes") return reply({ error: "Invalid action" }, 400);
    const offset = Number.isInteger(input.offset) ? Math.max(0, Math.min(input.offset, 1000000)) : 0;
    const limit = Number.isInteger(input.limit) ? Math.max(1, Math.min(input.limit, 25)) : 25;
    const result = input.action === "sync_subscribers" ? await syncSubscribers(offset, limit) : await syncUnsubscribes(offset, limit);
    return reply({ ok: true, action: input.action, ...result });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // Return discovery failures as structured status data so the admin UI can
    // show the upstream Benchmark error instead of a generic FunctionsHttpError.
    if (requestedAction === "status") {
      return reply({ connected: false, credentialsValid: true, setupRequired: true, diagnosticError: message, note: "Benchmark discovery failed. No contacts were changed." }, 200);
    }
    return reply({ error: message }, /administrator|session/i.test(message) ? 401 : 500);
  }
});
