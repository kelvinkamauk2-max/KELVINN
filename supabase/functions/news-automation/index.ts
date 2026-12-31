import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = { "Access-Control-Allow-Origin": "https://ironteal.pages.dev", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-ironteal-cron-secret", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

function decodeXml(value: string) {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, " ").trim();
}
function tag(xml: string, name: string) {
  const m = xml.match(new RegExp("<(?:[\\w-]+:)?" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w-]+:)?" + name + "\\s*>", "i"));
  return m ? decodeXml(m[1]) : "";
}
function safeFeed(raw: string) {
  const u = new URL(raw);
  if (u.protocol !== "https:" || u.username || u.password || ["localhost", "127.0.0.1", "::1"].includes(u.hostname) ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)) throw new Error("Feed URL must be a public HTTPS address");
  return u;
}
async function secret(name: string): Promise<string> {
  const { data, error } = await admin.rpc("get_news_automation_secret", { p_secret_name: name });
  if (error || !data) throw new Error("Missing server-side Vault secret: " + name);
  return String(data);
}
async function fetchFeedText(rawUrl: string, maxBytes = 1_500_000): Promise<string> {
  let current = safeFeed(rawUrl);
  const headers = { "User-Agent": "IronTealNewsBot/1.0 (+https://ironteal.pages.dev)", "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml" };
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await fetch(current, { headers, redirect: "manual", signal: AbortSignal.timeout(15000) });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || redirects === 3) throw new Error("Feed redirect is missing a location or exceeds the redirect limit");
      current = safeFeed(new URL(location, current).href);
      continue;
    }
    if (!response.ok) throw new Error("Feed returned HTTP " + response.status);
    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > maxBytes) {
      await response.body?.cancel();
      throw new Error("Feed response exceeds the 1.5 MB size limit");
    }
    if (!response.body) return "";
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error("Feed response exceeds the 1.5 MB size limit");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return new TextDecoder().decode(bytes);
  }
  throw new Error("Feed redirect limit exceeded");
}
async function parseFeed(url: string) {
  const xml = await fetchFeedText(url);
  const blocks = xml.match(/<(?:item|entry)(?:\s[^>]*)?>[\s\S]*?<\/(?:item|entry)\s*>/gi) || [];
  return blocks.slice(0, 15).map((block) => {
    const linkTag = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i);
    const link = linkTag ? linkTag[1] : tag(block, "link");
    const title = tag(block, "title");
    const description = tag(block, "description") || tag(block, "summary") || tag(block, "content");
    const date = tag(block, "pubDate") || tag(block, "published") || tag(block, "updated");
    try { const parsed = new URL(link, url); if (parsed.protocol !== "https:") return null; return { title, link: parsed.href, description: description.slice(0, 2500), date }; } catch (_) { return null; }
  }).filter((x) => x && x.title && x.link);
}
async function providerArticles(source: any, integration: any) {
  if (source.provider === "rss" || source.provider === "custom") return await parseFeed(source.feed_url);
  if (!integration?.secret_name) throw new Error("Enable the " + source.provider + " integration and configure its Vault secret");
  const key = await secret(integration.secret_name);
  const query = (source.keywords || []).join(" ") || source.feed_url || source.name;
  let endpoint: URL;
  const headers: Record<string,string> = { "Accept": "application/json", "User-Agent": "IronTealNewsBot/1.0" };
  if (source.provider === "newsapi") { endpoint = new URL("https://newsapi.org/v2/everything"); endpoint.searchParams.set("q", query); endpoint.searchParams.set("language", source.language_code || "en"); endpoint.searchParams.set("pageSize", "10"); headers["X-Api-Key"] = key; }
  else if (source.provider === "gnews") { endpoint = new URL("https://gnews.io/api/v4/search"); endpoint.searchParams.set("q", query); endpoint.searchParams.set("lang", source.language_code || "en"); endpoint.searchParams.set("max", "10"); endpoint.searchParams.set("apikey", key); }
  else if (source.provider === "guardian") { endpoint = new URL("https://content.guardianapis.com/search"); endpoint.searchParams.set("q", query); endpoint.searchParams.set("show-fields", "trailText"); endpoint.searchParams.set("page-size", "10"); endpoint.searchParams.set("api-key", key); }
  else if (source.provider === "mediastack") { endpoint = new URL("https://api.mediastack.com/v1/news"); endpoint.searchParams.set("keywords", query); endpoint.searchParams.set("languages", source.language_code || "en"); endpoint.searchParams.set("limit", "10"); endpoint.searchParams.set("access_key", key); }
  else throw new Error("Unsupported news provider: " + source.provider);
  const response = await fetch(endpoint, { headers, signal: AbortSignal.timeout(15000) });
  const raw = await response.text();
  if (!response.ok) throw new Error(source.provider + " returned HTTP " + response.status + ": " + raw.replaceAll(key, "[REDACTED]").slice(0, 180));
  const data = JSON.parse(raw);
  const rows = source.provider === "guardian" ? data.response?.results || [] : data.articles || data.data || [];
  return rows.slice(0,10).map((a: any) => {
    const link = a.url || a.webUrl;
    try { const u = new URL(link); if (u.protocol !== "https:") return null; return { title: String(a.title || a.webTitle || ""), link: u.href, description: String(a.description || a.content || a.fields?.trailText || "").slice(0,2500), date: a.publishedAt || a.published_at || a.webPublicationDate || "" }; } catch (_) { return null; }
  }).filter((a: any) => a && a.title && a.link);
}
async function createAiDraft(article: {title:string;link:string;description:string;date:string}, source: any, integration: any) {
  const key = await secret(integration.secret_name);
  const endpoint = integration.endpoint_url || "https://api.openai.com/v1/chat/completions";
  if (new URL(endpoint).hostname !== "api.openai.com") throw new Error("OpenAI endpoint must be api.openai.com");
  const response = await fetch(endpoint, { method: "POST", headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({ model: integration.settings?.model || "gpt-4o-mini", temperature: 0.2, response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "You are an editorial research assistant for IronTeal, a Kenya-focused independent newsroom. Create a concise original draft based only on the supplied source metadata and excerpt. Never invent facts, quotes, names, statistics or context. If the excerpt is insufficient, state that clearly in fact_check_notes and keep the draft cautious. Do not reproduce source wording. Return JSON with headline, dek, body, category, fact_check_notes. Body should be a short attributed news brief, not a fabricated full report. Include no unsupported direct quotes." },
        { role: "user", content: JSON.stringify({ source: source.name, source_url: article.link, published_at: article.date, headline: article.title, excerpt: article.description, instruction: "Write an original short draft for human editorial verification. Clearly identify what needs independent confirmation." }) }
      ] }) , signal: AbortSignal.timeout(45000) });
  const raw = await response.text();
  if (!response.ok) throw new Error("OpenAI request failed (" + response.status + "): " + raw.slice(0, 300));
  const payload = JSON.parse(raw);
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI provider returned an empty response");
  const draft = JSON.parse(content);
  if (!draft.headline || !draft.body) throw new Error("AI response did not include a headline and body");
  return { headline: String(draft.headline).slice(0, 300), dek: String(draft.dek || "").slice(0, 500),
    body: String(draft.body).slice(0, 12000), suggested_category: String(draft.category || "World").slice(0, 80),
    fact_check_notes: String(draft.fact_check_notes || "Verify all claims independently before publication.").slice(0, 4000) };
}
async function testIntegration(providerKey: string) {
  const { data: integration, error } = await admin.from("news_automation_integrations").select("*").eq("provider_key", providerKey).maybeSingle();
  if (error) throw error;
  if (!integration?.secret_name) throw new Error("Save a Vault secret reference before testing this provider");
  const key = await secret(integration.secret_name);
  let endpoint: URL;
  const headers: Record<string,string> = { "Accept": "application/json" };
  if (providerKey === "openai") { endpoint = new URL("https://api.openai.com/v1/models"); headers.Authorization = "Bearer " + key; }
  else if (providerKey === "newsapi") { endpoint = new URL("https://newsapi.org/v2/top-headlines?country=us&pageSize=1"); headers["X-Api-Key"] = key; }
  else if (providerKey === "gnews") { endpoint = new URL("https://gnews.io/api/v4/search?q=Kenya&max=1&apikey=" + encodeURIComponent(key)); }
  else if (providerKey === "guardian") { endpoint = new URL("https://content.guardianapis.com/search?q=Kenya&page-size=1&api-key=" + encodeURIComponent(key)); }
  else if (providerKey === "mediastack") { endpoint = new URL("https://api.mediastack.com/v1/news?keywords=Kenya&limit=1&access_key=" + encodeURIComponent(key)); }
  else throw new Error("Connection test is not available for this provider yet");
  const response = await fetch(endpoint, { headers, signal: AbortSignal.timeout(15000) });
  const textBody = await response.text();
  if (!response.ok) throw new Error(providerKey + " returned HTTP " + response.status + ": " + textBody.slice(0,180));
  await admin.from("news_automation_integrations").update({ last_tested_at: new Date().toISOString(), last_test_status: "success", last_error: null }).eq("id", integration.id);
  return { provider: providerKey, status: "success" };
}
async function runWorker() {
  const enqueue = await admin.rpc("enqueue_due_news_automation_jobs", { p_limit: 25 });
  if (enqueue.error) throw enqueue.error;
  const claimed = await admin.rpc("claim_news_automation_jobs", { p_limit: 10 });
  if (claimed.error) throw claimed.error;
  const jobs = claimed.data || [];
  let draftsCreated = 0;
  for (const job of jobs) {
    try {
      const { data: sources, error: sourceError } = await admin.from("news_automation_sources").select("*").eq("is_enabled", true).order("last_checked_at", { ascending: true, nullsFirst: true }).limit(12);
      if (sourceError) throw sourceError;
      const selectedSources = job.bot_key === "breaking_news_monitor"
        ? (sources || []).filter((source: any) => (source.topic_tags || []).some((tag: string) => ["breaking", "urgent", "alerts"].includes(String(tag).toLowerCase())))
        : (sources || []);
      if (!selectedSources.length) throw new Error(job.bot_key === "breaking_news_monitor"
        ? "No enabled breaking-news sources are configured. Tag at least one verified source with breaking."
        : "No enabled news sources are configured.");
      const { data: integrations, error: integrationError } = await admin.from("news_automation_integrations").select("*").eq("is_enabled", true);
      if (integrationError) throw integrationError;
      const ai = (integrations || []).find((x: any) => x.provider_key === "openai");
      if (!ai?.secret_name) throw new Error("Enable an OpenAI integration with a valid Vault secret before running draft generation");
      let seen = 0, made = 0, failures: string[] = [];
      for (const source of selectedSources) {
        if (seen >= 20) break;
        try {
          const provider = (integrations || []).find((x: any) => x.provider_key === source.provider);
          const articles = await providerArticles(source, provider);
          await admin.from("news_automation_sources").update({ last_checked_at: new Date().toISOString(), last_success_at: new Date().toISOString(), last_error: null }).eq("id", source.id);
          for (const article of articles) {
            if (seen >= 20) break;
            seen++;
            const { data: existing } = await admin.from("news_automation_drafts").select("id").contains("source_urls", [article.link]).limit(1).maybeSingle();
            if (existing) continue;
            const draft = await createAiDraft(article, source, ai);
            const { error } = await admin.from("news_automation_drafts").insert({ job_id: job.id, source_id: source.id, ...draft,
              source_urls: [article.link], attribution: "Source: " + source.name, ai_provider: "openai",
              model_name: ai.settings?.model || "gpt-4o-mini", generated_metadata: { source_published_at: article.date, source_headline: article.title, generated_at: new Date().toISOString() },
              review_status: "pending_review" });
            if (error) throw error;
            made++; draftsCreated++;
          }
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          failures.push(source.name + ": " + message.slice(0, 180));
          await admin.from("news_automation_sources").update({ last_checked_at: new Date().toISOString(), last_error: message.slice(0, 500) }).eq("id", source.id);
        }
      }
      await admin.from("news_automation_jobs").update({ status: "succeeded", finished_at: new Date().toISOString(), result_summary: { bot_key: job.bot_key, sources_checked: selectedSources.length, articles_seen: seen, drafts_created: made, warnings: failures.slice(0, 10) }, updated_at: new Date().toISOString() }).eq("id", job.id);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const { data: jobState } = await admin.from("news_automation_jobs").select("attempt_count,max_attempts").eq("id", job.id).maybeSingle();
      const retry = !!jobState && jobState.attempt_count < jobState.max_attempts;
      await admin.from("news_automation_jobs").update({
        status: retry ? "queued" : "failed",
        scheduled_for: retry ? new Date(Date.now() + Math.min(30, Math.pow(2, jobState.attempt_count)) * 60000).toISOString() : job.scheduled_for,
        finished_at: retry ? null : new Date().toISOString(),
        error_message: message.slice(0, 1000),
        updated_at: new Date().toISOString()
      }).eq("id", job.id);
    }
  }
  return { enqueued: enqueue.data || 0, processed: jobs.length, drafts_created: draftsCreated };
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Authentication required" }, 401);
  let isService = token === serviceKey;
  let isCron = false;
  const cronSecret = req.headers.get("x-ironteal-cron-secret") || "";
  if (!isService && cronSecret) {
    try {
      const expected = await secret("ironteal_news_automation_cron");
      isCron = Boolean(expected) && cronSecret === expected;
    } catch (_) {
      isCron = false;
    }
  }
  if (!token && !isCron) return json({ error: "Authentication required" }, 401);
  if (!isService && !isCron) {
    const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY") || "", { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false } });
    const { data: userData, error } = await userClient.auth.getUser(token);
    if (error || !userData.user) return json({ error: "Invalid session" }, 401);
    const { data: role } = await userClient.rpc("current_role");
    if (!["editor", "admin"].includes(String(role))) return json({ error: "Only editors and admins may run automation" }, 403);
  }
  let actionBody: any = {};
  try {
    actionBody = await req.json().catch(() => ({}));
    if (actionBody.action === "test_integration") return json(await testIntegration(String(actionBody.provider_key || "")));
    if (actionBody.action !== "run_due") return json({ error: "Unsupported action" }, 400);
    const result = await runWorker();
    return json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Automation worker failed";
    if (actionBody.action === "test_integration" && actionBody.provider_key) {
      await admin.from("news_automation_integrations").update({ last_tested_at: new Date().toISOString(), last_test_status: "failed", last_error: message.slice(0, 500) }).eq("provider_key", actionBody.provider_key);
    }
    return json({ error: message }, 500);
  }
});