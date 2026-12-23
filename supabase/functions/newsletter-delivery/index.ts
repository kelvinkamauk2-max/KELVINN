import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "https://ironteal.pages.dev",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, service, { auth: { persistSession: false } });

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]!));
}
function htmlText(s: string) {
  return s.split(/\n{2,}/).map((p) => "<p style=\"margin:0 0 16px;line-height:1.65\">" + esc(p).replace(/\n/g,"<br>") + "</p>").join("");
}
async function requireAdmin(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Administrator sign-in is required");
  const userClient = createClient(url, anon, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false } });
  const { data: { user }, error } = await userClient.auth.getUser(token);
  if (error || !user) throw new Error("Invalid administrator session");
  const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profileError || profile?.role !== "admin") throw new Error("Administrator access is required");
  return user;
}
async function sendOne(campaign: any, recipient: any, apiKey: string, from: string, fromName: string, sponsors: any[]) {
  if (!recipient.subscriber || recipient.subscriber.status !== "subscribed" || !recipient.subscriber.token || !recipient.subscriber.consent_at || !String(recipient.subscriber.consent_source || "").trim()) {
    await admin.from("newsletter_campaign_recipients").update({ status: "skipped", last_error: "Subscriber is no longer subscribed, consent evidence is incomplete, or no unsubscribe token exists" }).eq("id", recipient.id);
    return { sent: false, skipped: true };
  }
  const unsubscribe = url + "/functions/v1/newsletter-webhook?action=unsubscribe&token=" + encodeURIComponent(recipient.subscriber.token);
  const sponsorHtml = sponsors.map((s: any) => {
    const link = /^https?:\/\//i.test(s.target_url || "") ? '<p><a href="' + esc(s.target_url) + '">Learn more</a></p>' : "";
    return '<section style="border:1px solid #dce5e2;padding:14px;margin:18px 0;border-radius:10px"><p style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#52635e">Sponsored · ' + esc(s.sponsor_name) + '</p><h3 style="margin:6px 0">' + esc(s.headline || s.sponsor_name) + '</h3><p>' + esc(s.copy_text || "") + '</p>' + link + '</section>';
  }).join("");
  const body = htmlText(campaign.body_text || "");
  const html = '<!doctype html><html><body style="margin:0;background:#f5f8f7;color:#142622;font-family:Arial,sans-serif"><div style="display:none;max-height:0;overflow:hidden;opacity:0">' + esc(campaign.preview_text || '') + '</div><div style="max-width:640px;margin:24px auto;background:#fff;padding:28px;border-radius:12px"><p style="font-size:12px;color:#53645f">IRONTEAL NEWSLETTER</p><div style="font-size:14px;line-height:1.65">' + body + '</div>' + sponsorHtml + '<hr style="border:0;border-top:1px solid #e3e9e7;margin:28px 0"><p style="font-size:12px;color:#687873">You are receiving this email because you opted in to IronTeal updates. <a href="' + unsubscribe + '">Unsubscribe</a>.</p></div></body></html>';
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json", "Idempotency-Key": "ironteal-newsletter-" + campaign.id + "-" + recipient.id },
    body: JSON.stringify({
      from: fromName ? fromName + " <" + from + ">" : from,
      to: [recipient.email_snapshot],
      subject: campaign.subject,
      html,
      text: (campaign.body_text || "") + (sponsors.length ? "\n\nSponsored content:\n" + sponsors.map((s: any) => s.sponsor_name + ": " + (s.headline || "") + "\n" + (s.copy_text || "") + "\n" + (s.target_url || "")).join("\n\n") : "") + "\n\nUnsubscribe: " + unsubscribe,
      headers: { "List-Unsubscribe": "<" + unsubscribe + ">", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      tags: [{ name: "campaign_id", value: campaign.id.slice(0, 50) }],
    }),
    signal: AbortSignal.timeout(20000),
  });
  const raw = await response.text();
  let payload: any = {};
  try { payload = JSON.parse(raw); } catch (_) { /* provider error handled below */ }
  if (!response.ok || !payload.id) throw new Error("Resend HTTP " + response.status + ": " + raw.slice(0, 500));
  const { error } = await admin.from("newsletter_campaign_recipients").update({
    status: "sent", provider_message_id: payload.id, sent_at: new Date().toISOString(), last_error: "",
  }).eq("id", recipient.id);
  if (error) throw error;
  return { sent: true, id: payload.id };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    await requireAdmin(req);
    const input = await req.json();
    if (input.action !== "send" || typeof input.campaign_id !== "string") return reply({ error: "Invalid request" }, 400);
    if (Deno.env.get("NEWSLETTER_DELIVERY_ENABLED") !== "true") return reply({ error: "Newsletter email delivery is paused. Enable NEWSLETTER_DELIVERY_ENABLED only after a verified sending domain, approved sender identity and opt-in recipient review are complete." }, 503);
    const apiKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("NEWSLETTER_FROM_EMAIL");
    const fromName = Deno.env.get("NEWSLETTER_FROM_NAME") || "IronTeal";
    if (!apiKey || !from) return reply({ error: "Newsletter delivery is not configured. Add RESEND_API_KEY and NEWSLETTER_FROM_EMAIL to Supabase Edge Function secrets first." }, 503);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) return reply({ error: "NEWSLETTER_FROM_EMAIL is not a valid sender address" }, 503);

    const { data: campaign, error: campaignError } = await admin.from("newsletter_campaigns").select("*").eq("id", input.campaign_id).maybeSingle();
    if (campaignError || !campaign) return reply({ error: "Campaign not found" }, 404);
    if (!["queued", "sending", "failed"].includes(campaign.status)) return reply({ error: "Only a prepared campaign can be sent" }, 409);
    if (campaign.scheduled_at && new Date(campaign.scheduled_at).getTime() > Date.now()) return reply({ error: "This campaign is scheduled for a later time. Manual send is blocked until its scheduled time." }, 409);

    const { data: recipients, error: recipientError } = await admin.from("newsletter_campaign_recipients")
      .select("id,email_snapshot,first_name_snapshot,subscriber_id,status,newsletter_subscribers(id,status,token,consent_at,consent_source)")
      .eq("campaign_id", campaign.id).in("status", ["pending", "failed"]).order("created_at").limit(25);
    if (recipientError) throw recipientError;
    if (!recipients?.length) {
      await admin.from("newsletter_campaigns").update({ status: "sent", sent_at: campaign.sent_at || new Date().toISOString(), last_error: "" }).eq("id", campaign.id);
      return reply({ message: "No pending recipients remain. Campaign marked complete.", processed: 0, remaining: 0 });
    }
    let sponsors: any[] = [];
    if (campaign.edition_id) {
      const { data } = await admin.from("newsletter_sponsorships").select("sponsor_name,headline,copy_text,target_url,status,slot_position")
        .eq("edition_id", campaign.edition_id).in("status", ["ready", "published"]).order("slot_position");
      sponsors = data || [];
    }
    await admin.from("newsletter_campaigns").update({ status: "sending", send_started_at: campaign.send_started_at || new Date().toISOString(), last_error: "" }).eq("id", campaign.id);
    let sent = 0, failed = 0;
    const errors: string[] = [];
    for (const recipient of recipients) {
      try {
        const r = await sendOne(campaign, { ...recipient, subscriber: recipient.newsletter_subscribers }, apiKey, from, fromName, sponsors);
        if (r.sent) sent++; else failed++;
      } catch (e) {
        failed++;
        const message = e instanceof Error ? e.message : String(e);
        errors.push(message.slice(0, 300));
        await admin.from("newsletter_campaign_recipients").update({ status: "failed", last_error: message.slice(0, 1000) }).eq("id", recipient.id);
      }
    }
    const [{ count: remaining }, { count: sentCount }, { count: failedCount }] = await Promise.all([
      admin.from("newsletter_campaign_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id).in("status", ["pending"]),
      admin.from("newsletter_campaign_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id).in("status", ["sent", "delivered", "bounced", "complained"]),
      admin.from("newsletter_campaign_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id).eq("status", "failed"),
    ]);
    const complete = (remaining || 0) === 0 && (failedCount || 0) === 0;
    await admin.from("newsletter_campaigns").update({
      status: complete ? "sent" : ((failedCount || 0) > 0 ? "failed" : "queued"),
      sent_at: complete ? new Date().toISOString() : null,
      sent_count: sentCount || 0,
      last_error: errors.slice(0, 3).join(" | ").slice(0, 2000),
    }).eq("id", campaign.id);
    return reply({
      message: complete ? "All newsletter recipients have been processed." : "Batch complete. Use Send next batch to continue or retry failed recipients.",
      processed: recipients.length, sent, failed, remaining: (remaining || 0) + (failedCount || 0),
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return reply({ error: message }, /administrator|session/i.test(message) ? 401 : 500);
  }
});
