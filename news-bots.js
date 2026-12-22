(function () {
  "use strict";
  var sb = window.supabase && window.SUPABASE_URL && window.SUPABASE_ANON_KEY
    ? window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY) : null;
  var $ = function (id) { return document.getElementById(id); };
  var status = $("bot-status");
  var state = { sources: [], schedules: [], integrations: [], drafts: [] };
  function say(message) { if (status) status.textContent = message || ""; }
  function setControlsAvailable(available) {
    ["source-form", "schedule-form", "integration-form"].forEach(function (id) {
      var form = $(id);
      if (form) form.querySelectorAll("input,select,textarea,button").forEach(function (control) {
        control.disabled = !available;
      });
    });
    var run = $("run-now");
    if (run) run.disabled = !available;
    document.documentElement.setAttribute("data-news-bots-backend", available ? "online" : "offline");
  }
  function unavailable(message) {
    setControlsAvailable(false);
    say(message || "The control centre is available, but Supabase cannot be reached. Your existing newsroom and public pages are unaffected. Reconnect and refresh to manage automation.");
  }
  function node(tag, text, cls) { var n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; }
  function button(label, action, cls) { var b = node("button", label, "bot-btn " + (cls || "")); b.type = "button"; b.addEventListener("click", action); return b; }
  function safeExternal(url) { try { var u = new URL(url); return u.protocol === "https:" ? u.href : ""; } catch (_) { return ""; } }
  function list(id, rows, render, empty) { var box = $(id); box.replaceChildren(); if (!rows.length) { box.appendChild(node("p", empty, "bot-meta")); return; } rows.forEach(function (r) { box.appendChild(render(r)); }); }
  function item(title, detail) { var x = node("article", null, "bot-item"); x.appendChild(node("h3", title)); x.appendChild(node("p", detail, "bot-meta")); return x; }
  async function load() {
    if (!sb) { unavailable("Supabase is not configured. The control centre remains viewable, but database actions are paused."); return; }
    say("Loading automation controls…");
    var results;
    try { results = await Promise.all([
      sb.from("news_automation_sources").select("*").order("created_at", { ascending: false }),
      sb.from("news_automation_schedules").select("*").order("created_at", { ascending: false }),
      sb.from("news_automation_integrations").select("id,provider_key,display_name,is_enabled,secret_name,endpoint_url,last_tested_at,last_test_status,last_error").order("provider_key"),
      sb.from("news_automation_drafts").select("id,headline,dek,body,suggested_category,source_urls,attribution,ai_provider,model_name,fact_check_notes,review_status,created_at").eq("review_status", "pending_review").order("created_at", { ascending: false }).limit(100)
    ]); } catch (error) {
      unavailable("Supabase is temporarily unavailable. The control centre is still open, but changes are paused. Please refresh when the connection returns.");
      return;
    }
    var labels = ["sources", "schedules", "integrations", "drafts"];
    for (var i=0;i<results.length;i++) {
      if (results[i].error) {
        unavailable("Could not load " + labels[i] + ": " + results[i].error.message + ". The page remains available; database actions are paused until the service recovers.");
        return;
      }
      state[labels[i]] = results[i].data || [];
    }
    setControlsAvailable(true);
    $("kpi-sources").textContent = state.sources.filter(function(x){return x.is_enabled;}).length;
    $("kpi-schedules").textContent = state.schedules.filter(function(x){return x.is_enabled;}).length;
    $("kpi-integrations").textContent = state.integrations.filter(function(x){return x.is_enabled;}).length;
    $("kpi-pending").textContent = state.drafts.length;
    renderSources(); renderSchedules(); renderIntegrations(); renderDrafts(); say("Automation controls refreshed.");
  }
  function renderSources() {
    list("sources-list", state.sources, function (s) {
      var x=item(s.name, s.feed_url + " · every " + s.poll_interval_minutes + " min · " + (s.is_enabled ? "Enabled" : "Paused"));
      x.appendChild(button(s.is_enabled ? "Pause source" : "Enable source", async function(){var r=await sb.from("news_automation_sources").update({is_enabled:!s.is_enabled,updated_at:new Date().toISOString()}).eq("id",s.id);say(r.error?r.error.message:"Source updated.");load();}));
      x.appendChild(button("Delete", async function(){if(!confirm("Delete this source?"))return;var r=await sb.from("news_automation_sources").delete().eq("id",s.id);say(r.error?r.error.message:"Source deleted.");load();}));
      return x;
    }, "No sources configured yet.");
  }
  function renderSchedules() {
    list("schedules-list", state.schedules, function (s) {
      var x=item(s.name, s.bot_key.replace(/_/g," ") + " · every " + s.interval_minutes + " min · " + (s.timezone || "Africa/Nairobi") + " · " + (s.is_enabled ? "Enabled" : "Paused"));
      x.appendChild(button(s.is_enabled ? "Pause schedule" : "Enable schedule", async function(){var patch={is_enabled:!s.is_enabled,updated_at:new Date().toISOString()};if(!s.is_enabled)patch.next_run_at=new Date(Date.now()+60000).toISOString();var r=await sb.from("news_automation_schedules").update(patch).eq("id",s.id);say(r.error?r.error.message:"Schedule updated.");load();}));
      x.appendChild(button("Delete", async function(){if(!confirm("Delete this schedule?"))return;var r=await sb.from("news_automation_schedules").delete().eq("id",s.id);say(r.error?r.error.message:"Schedule deleted.");load();}));
      return x;
    }, "No bot schedules configured.");
  }
  async function callWorker(payload) {
    var s = await sb.auth.getSession();
    var token = s.data && s.data.session && s.data.session.access_token;
    if (!token) throw new Error("Sign in again to use the automation worker.");
    var response = await fetch(SUPABASE_URL + "/functions/v1/news-automation", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token }, body: JSON.stringify(payload) });
    var data = await response.json();
    if (!response.ok) throw new Error(data.error || "Worker returned HTTP " + response.status);
    return data;
  }
  function renderIntegrations() {
    list("integrations-list", state.integrations, function (p) {
      var x=item(p.display_name, p.provider_key + " · Vault reference: " + (p.secret_name || "not set") + " · " + (p.is_enabled ? "Enabled" : "Disabled") + (p.last_test_status ? " · Last test: " + p.last_test_status : ""));
      x.appendChild(button("Test connection", async function(){say("Testing " + p.provider_key + " securely…");try{await callWorker({action:"test_integration",provider_key:p.provider_key});say(p.display_name + " connection verified.");load();}catch(err){say("Connection test failed: " + err.message);load();}}));
      x.appendChild(button(p.is_enabled ? "Disable" : "Enable", async function(){var r=await sb.from("news_automation_integrations").update({is_enabled:!p.is_enabled,updated_at:new Date().toISOString()}).eq("id",p.id);say(r.error?r.error.message:"Integration updated.");load();}));
      return x;
    }, "No provider integrations configured.");
  }
  function renderDrafts() {
    list("drafts-list", state.drafts, function (d) {
      var x=item(d.headline, (d.suggested_category || "World") + " · " + new Date(d.created_at).toLocaleString() + " · " + (d.ai_provider || "Automation"));
      if (d.dek) x.appendChild(node("p",d.dek));
      var body=node("details");var summary=node("summary","Read draft and verification notes");body.appendChild(summary);body.appendChild(node("p",d.body));if(d.fact_check_notes)body.appendChild(node("p","Fact-check notes: "+d.fact_check_notes,"bot-meta"));if(d.attribution)body.appendChild(node("p","Attribution: "+d.attribution,"bot-meta"));
      (d.source_urls||[]).forEach(function(url){var safe=safeExternal(url);if(safe){var a=node("a",safe);a.href=safe;a.target="_blank";a.rel="noopener noreferrer";body.appendChild(a);body.appendChild(node("br"));}});x.appendChild(body);
      var actions=node("div",null,"bot-actions");var note=node("input");note.type="text";note.placeholder="Editor note (optional)";note.maxLength=1000;note.setAttribute("aria-label","Editor note");actions.appendChild(note);
      [["approved","Approve"],["revision_requested","Request revision"],["rejected","Reject"]].forEach(function(choice){actions.appendChild(button(choice[1],async function(){if(choice[0]==="rejected"&&!confirm("Reject this automated draft?"))return;var r=await sb.rpc("review_news_automation_draft",{p_draft_id:d.id,p_decision:choice[0],p_note:note.value.trim()});say(r.error?"Review failed: "+r.error.message:"Decision recorded. Approved drafts still require the separate publishing workflow.");if(!r.error)load();}));});
      x.appendChild(actions);return x;
    }, "No automated drafts are waiting for review.");
  }
  $("source-form").addEventListener("submit",async function(e){e.preventDefault();var f=e.currentTarget;var provider=f.elements.provider.value;var raw=f.elements.feed_url.value.trim();var url=provider==="rss"?safeExternal(raw):raw;if(!url){say("RSS source must be a valid HTTPS URL.");return;}var payload={name:f.elements.name.value.trim(),provider:provider,feed_url:url,topic_tags:f.elements.topic_tags.value.split(",").map(x=>x.trim()).filter(Boolean),keywords:f.elements.keywords.value.split(",").map(x=>x.trim()).filter(Boolean),poll_interval_minutes:Number(f.elements.poll_interval_minutes.value),country_code:f.elements.country_code.value.trim().toUpperCase()||"KE",is_enabled:true};var r=await sb.from("news_automation_sources").insert(payload);say(r.error?r.error.message:"Source added.");if(!r.error){f.reset();f.elements.poll_interval_minutes.value=30;f.elements.country_code.value="KE";load();}});
  $("schedule-form").addEventListener("submit",async function(e){e.preventDefault();var f=e.currentTarget;var payload={name:f.elements.name.value.trim(),bot_key:f.elements.bot_key.value,interval_minutes:Number(f.elements.interval_minutes.value),timezone:f.elements.timezone.value.trim()||"Africa/Nairobi",description:f.elements.description.value.trim(),is_enabled:true,next_run_at:new Date(Date.now()+60000).toISOString()};var r=await sb.from("news_automation_schedules").insert(payload);say(r.error?r.error.message:"Schedule created. It will run after the server worker is deployed.");if(!r.error){f.reset();f.elements.interval_minutes.value=360;f.elements.timezone.value="Africa/Nairobi";load();}});
  $("integration-form").addEventListener("submit",async function(e){e.preventDefault();var f=e.currentTarget;var p=f.elements.provider_key.value;var payload={provider_key:p,display_name:f.elements.display_name.value.trim(),secret_name:f.elements.secret_name.value.trim(),endpoint_url:f.elements.endpoint_url.value.trim()||null,is_enabled:false};var r=await sb.from("news_automation_integrations").upsert(payload,{onConflict:"provider_key"});say(r.error?r.error.message:"Vault reference saved. Integration remains disabled until server-side credentials and connectivity are verified.");if(!r.error){f.reset();load();}});
  $("run-now").addEventListener("click",async function(){var out=$("run-status");out.textContent="Starting secure worker…";try{var data=await callWorker({action:"run_due"});out.textContent="Worker completed: "+(data.processed||0)+" job(s), "+(data.drafts_created||0)+" draft(s) created. All drafts remain pending editor review.";load();}catch(err){out.textContent="Worker unavailable: "+err.message+". Confirm the Edge Function is deployed and its secrets are configured.";}});
  $("refresh-all").addEventListener("click",load);
  document.querySelectorAll("[data-tab]").forEach(function(b){b.addEventListener("click",function(){document.querySelectorAll("[data-tab]").forEach(function(x){x.setAttribute("aria-selected",String(x===b));});document.querySelectorAll(".bot-panel").forEach(function(p){p.hidden=p.id!=="panel-"+b.dataset.tab;});});});
  if(!sb){unavailable("Supabase is not configured. The control centre remains viewable, but database actions are paused.");return;}load();
})();