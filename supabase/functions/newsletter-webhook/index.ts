import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, svix-id, svix-timestamp, svix-signature", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Content-Type": "application/json" };
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const page = (message: string, status = 200) => new Response("<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width\"><title>IronTeal Newsletter</title></head><body style=\"font:16px Arial,sans-serif;max-width:560px;margin:15vh auto;padding:24px;color:#17312b\"><h1>IronTeal Newsletter</h1><p>" + message + "</p></body></html>", { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

function decodeBase64(value: string): Uint8Array {
  const raw = atob(value);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function validSignature(req: Request, body: string, secret: string) {
  const id = req.headers.get("svix-id") || "";
  const timestamp = req.headers.get("svix-timestamp") || "";
  const signature = req.headers.get("svix-signature") || "";
  if (!id || !timestamp || !signature) return false;
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
  const keyText = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  let keyBytes: Uint8Array;
  try { keyBytes = decodeBase64(keyText); } catch (_) { return false; }
  const keyBuffer = new ArrayBuffer(keyBytes.byteLength);
  new Uint8Array(keyBuffer).set(keyBytes);
  const key = await crypto.subtle.importKey("raw", keyBuffer, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const message = new TextEncoder().encode(id + "." + timestamp + "." + body);
  const messageBuffer = new ArrayBuffer(message.byteLength);
  new Uint8Array(messageBuffer).set(message);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, messageBuffer));
  let binary = ""; digest.forEach((b) => binary += String.fromCharCode(b));
  const expected = btoa(binary);
  return signature.split(" ").some((part) => {
    const pieces = part.split(",");
    return pieces.length === 2 && pieces[0] === "v1" && constantTimeEqual(pieces[1], expected);
  });
}
async function refreshMetrics(campaignId: string) {
  const [sent, delivered, bounced, opened, clicked] = await Promise.all([
    db.from("newsletter_campaign_recipients").select("id", { count:"exact", head:true }).eq("campaign_id",campaignId).in("status",["sent","delivered","bounced","complained"]),
    db.from("newsletter_campaign_recipients").select("id", { count:"exact", head:true }).eq("campaign_id",campaignId).not("delivered_at","is",null),
    db.from("newsletter_campaign_recipients").select("id", { count:"exact", head:true }).eq("campaign_id",campaignId).eq("status","bounced"),
    db.from("newsletter_campaign_recipients").select("id", { count:"exact", head:true }).eq("campaign_id",campaignId).not("opened_at","is",null),
    db.from("newsletter_campaign_recipients").select("id", { count:"exact", head:true }).eq("campaign_id",campaignId).not("clicked_at","is",null),
  ]);
  await db.from("newsletter_campaigns").update({ sent_count:sent.count||0,delivered_count:delivered.count||0,bounced_count:bounced.count||0,opened_count:opened.count||0,clicked_count:clicked.count||0 }).eq("id",campaignId);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const incoming = new URL(req.url);
  if (incoming.searchParams.get("action") === "unsubscribe") {
    const token = incoming.searchParams.get("token") || "";
    if (!/^[a-f0-9-]{24,64}$/i.test(token)) return page("This unsubscribe link is invalid.", 400);
    const { data, error } = await db.from("newsletter_subscribers").update({ status:"unsubscribed" }).eq("token",token).eq("status","subscribed").select("id").maybeSingle();
    if (error) return page("We could not process your request. Please contact the newsroom.", 500);
    if (!data) return page("This address is already unsubscribed or the link has expired.");
    return page("You have been unsubscribed successfully. We will not send you further newsletter emails.");
  }
  if (req.method !== "POST") return json({ error:"Method not allowed" },405);
  const secret = Deno.env.get("RESEND_WEBHOOK_SECRET");
  if (!secret) return json({ error:"Webhook signing secret is not configured" },503);
  const raw = await req.text();
  if (!await validSignature(req,raw,secret)) return json({ error:"Invalid webhook signature" },401);
  let event: any;
  try { event = JSON.parse(raw); } catch (_) { return json({ error:"Invalid JSON payload" },400); }
  const type = String(event.type || "");
  const map: Record<string,string> = {
    "email.sent":"sent","email.delivered":"delivered","email.bounced":"bounced",
    "email.complained":"complained","email.opened":"opened","email.clicked":"clicked",
    "email.delivery_delayed":"delivery_delayed",
  };
  const eventType = map[type];
  if (!eventType) return json({ received:true, ignored:true });
  const messageId = String(event.data?.email_id || event.data?.id || "");
  if (!messageId) return json({ received:true, ignored:true, reason:"Missing provider message id" });
  const { data: recipient, error: findError } = await db.from("newsletter_campaign_recipients")
    .select("id,campaign_id,subscriber_id,status").eq("provider_message_id",messageId).maybeSingle();
  if (findError) return json({ error:"Could not match email event" },500);
  if (!recipient) return json({ received:true, matched:false });
  const eventId = req.headers.get("svix-id") || crypto.randomUUID();
  const { error: eventError } = await db.from("newsletter_campaign_events").insert({
    provider_event_id:eventId,campaign_id:recipient.campaign_id,recipient_id:recipient.id,event_type:eventType,
    clicked_url:String(event.data?.click?.link || event.data?.clicked_url || "").slice(0,2000),
    occurred_at:event.created_at || new Date().toISOString(),payload:event,
  });
  if (eventError && eventError.code !== "23505") return json({ error:"Could not record provider event" },500);
  if (eventError?.code === "23505") return json({ received:true, duplicate:true });
  const now = new Date().toISOString();
  const patch: Record<string,unknown> = {};
  if (eventType === "delivered") { patch.status="delivered"; patch.delivered_at=now; }
  if (eventType === "bounced") patch.status="bounced";
  if (eventType === "complained") patch.status="complained";
  if (eventType === "opened") patch.opened_at=now;
  if (eventType === "clicked") patch.clicked_at=now;
  if (Object.keys(patch).length) await db.from("newsletter_campaign_recipients").update(patch).eq("id",recipient.id);
  if ((eventType === "bounced" || eventType === "complained") && recipient.subscriber_id) {
    await db.from("newsletter_subscribers").update({ status:eventType }).eq("id",recipient.subscriber_id);
  }
  await refreshMetrics(recipient.campaign_id);
  return json({ received:true, type:eventType });
});
