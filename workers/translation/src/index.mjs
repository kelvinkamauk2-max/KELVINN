const MODEL = "@cf/meta/m2m100-1.2b";
const LANGUAGES = { sw: "swahili", fr: "french", ar: "arabic" };
const MAX_SEGMENTS = 8, MAX_CHARS = 3500, DAILY_MAX_REQUESTS = 60, DAILY_MAX_CHARS = 20000;
function json(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: {
    "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
    "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS, GET",
    "access-control-allow-headers": "content-type", "vary": "Origin"
  }});
}
async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}
function translatedText(result) {
  return typeof result === "string" ? result : (result?.translated_text || result?.translation || result?.text || "");
}
async function reserveDaily(db, day, count, chars) {
  const sql = "INSERT INTO translation_daily_usage (day, request_count, input_chars) VALUES (?, ?, ?) " +
    "ON CONFLICT(day) DO UPDATE SET request_count=request_count+excluded.request_count, " +
    "input_chars=input_chars+excluded.input_chars WHERE request_count+excluded.request_count<=? " +
    "AND input_chars+excluded.input_chars<=? RETURNING request_count";
  const result = await db.prepare(sql).bind(day, count, chars, DAILY_MAX_REQUESTS, DAILY_MAX_CHARS).all();
  return Array.isArray(result.results) && result.results.length === 1;
}
async function allowIp(cache, ip, now) {
  const key = "rate:" + await digest(ip) + ":" + Math.floor(now / 60000);
  const current = Number(await cache.get(key) || 0);
  if (current >= 12) return false;
  await cache.put(key, String(current + 1), { expirationTtl: 120 });
  return true;
}
async function handle(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowedOrigins = String(env.ALLOWED_ORIGINS || env.ALLOWED_ORIGIN || "https://ironteal.pages.dev")
    .split(",").map(value => value.trim()).filter(Boolean);
  // Cloudflare Pages uses a stable branch-preview hostname under this
  // project domain. Permit HTTPS origins with exactly one project subdomain
  // even when a deployed Worker still has an older ALLOWED_ORIGINS variable.
  // Production remains explicitly listed above; unrelated origins stay denied.
  let isIronTealPreview = false;
  try {
    const parsedOrigin = new URL(origin);
    const labels = parsedOrigin.hostname.split(".");
    isIronTealPreview = parsedOrigin.protocol === "https:" &&
      !parsedOrigin.port &&
      labels.length === 4 &&
      labels.slice(1).join(".") === "ironteal.pages.dev";
  } catch {}
  const originAllowed = allowedOrigins.includes(origin) || isIronTealPreview;
  const allowed = originAllowed ? origin : allowedOrigins[0];
  if (origin && !originAllowed) return new Response("Origin not allowed", { status: 403 });
  if (request.method === "OPTIONS") return json({ ok: true }, 200, allowed);
  if (request.method === "GET") return json({ ok: true, service: "IronTeal public translation", languages: ["en","sw","fr","ar"], mode: "optional" }, 200, allowed);
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, allowed);
  if (!env.AI || !env.CACHE || !env.USAGE) return json({ error: "Translation service is not configured" }, 503, allowed);
  const contentType = request.headers.get("Content-Type") || "";
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (!contentType.toLowerCase().includes("application/json")) return json({ error: "JSON content type required" }, 415, allowed);
  if (contentLength > 64000) return json({ error: "Request body too large" }, 413, allowed);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, allowed); }
  const target = String(body?.targetLang || ""), segments = body?.segments;
  if (!Object.prototype.hasOwnProperty.call(LANGUAGES, target)) return json({ error: "Unsupported target language" }, 400, allowed);
  if (!Array.isArray(segments) || segments.length < 1 || segments.length > MAX_SEGMENTS) return json({ error: "Send between 1 and 8 text segments" }, 400, allowed);
  let total = 0;
  const clean = [];
  for (const item of segments) {
    const id = String(item?.id || ""), text = typeof item?.text === "string" ? item.text.trim() : "";
    if (!id || id.length > 80 || !text || text.length > MAX_CHARS) return json({ error: "Invalid text segment" }, 400, allowed);
    total += text.length; clean.push({ id, text });
  }
  if (total > MAX_CHARS) return json({ error: "Text batch exceeds the 3,500 character limit" }, 413, allowed);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown", now = Date.now();
  if (!(await allowIp(env.CACHE, ip, now))) return json({ error: "Please wait before requesting another translation" }, 429, allowed);
  const output = [], misses = [];
  for (const item of clean) {
    const key = "translation:v1:" + target + ":" + await digest(item.text);
    const cached = await env.CACHE.get(key);
    if (cached) output.push({ id: item.id, text: cached, cached: true });
    else misses.push({ ...item, key });
  }
  if (misses.length) {
    const day = new Date(now).toISOString().slice(0, 10);
    const chars = misses.reduce((sum, item) => sum + item.text.length, 0);
    if (!(await reserveDaily(env.USAGE, day, misses.length, chars))) {
      return json({ error: "The free translation allowance for today has been reached", code: "DAILY_LIMIT" }, 429, allowed);
    }
    for (const item of misses) {
      try {
        const result = await env.AI.run(MODEL, { text: item.text, source_lang: "english", target_lang: LANGUAGES[target] });
        const value = translatedText(result).trim();
        if (!value) throw new Error("Empty model response");
        output.push({ id: item.id, text: value, cached: false });
        await env.CACHE.put(item.key, value, { expirationTtl: 2592000 });
      } catch {
        return json({ error: "Translation is temporarily unavailable", code: "INFERENCE_UNAVAILABLE", translated: output }, 503, allowed);
      }
    }
  }
  return json({ translations: clean.map(item => output.find(x => x.id === item.id)).filter(Boolean), targetLang: target }, 200, allowed);
}
export default { async fetch(request, env) { return handle(request, env); } };
