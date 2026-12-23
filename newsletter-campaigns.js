(function(){
  var sb=RMS.init(), session=null, subscribers=[], segments=[], editions=[], campaigns=[], benchmarkState=null;
  var benchmarkOffsets={sync_subscribers:0,sync_unsubscribes:0};
  try{benchmarkOffsets.sync_subscribers=Number(localStorage.getItem("it-benchmark-subscribers-offset")||0);benchmarkOffsets.sync_unsubscribes=Number(localStorage.getItem("it-benchmark-unsubscribes-offset")||0);}catch(e){}
  var $=function(id){return document.getElementById(id);};
  function say(s){$("nc-status").textContent=s;}
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  function tags(v){return String(v||"").split(/[;,]/).map(function(x){return x.trim().toLowerCase();}).filter(Boolean);}
  function csvRows(text){
    var rows=[], row=[], cell="", quoted=false;
    for(var i=0;i<text.length;i++){var c=text[i];if(c==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++;}else if(c==='"'){quoted=!quoted;}else if(c===","&&!quoted){row.push(cell);cell="";}else if((c==="\n"||c==="\r")&&!quoted){if(c==="\r"&&text[i+1]==="\n")i++;row.push(cell);if(row.some(function(x){return x.trim();}))rows.push(row);row=[];cell="";}else cell+=c;}
    row.push(cell);if(row.some(function(x){return x.trim();}))rows.push(row);return rows;
  }
  function rulesFor(segment){return segment&&segment.rules?segment.rules:{};}
  function hasConsent(s){return !!(s&&s.status==="subscribed"&&s.consent_at&&String(s.consent_source||"").trim()&&s.token);}
  function matches(sub, rules){var region=String(rules.region||"").toLowerCase(), tag=String(rules.tag||"").toLowerCase();return hasConsent(sub)&&(!region||String(sub.region||"").toLowerCase().includes(region))&&(!tag||(sub.tags||[]).map(function(x){return String(x).toLowerCase();}).includes(tag));}
  function consentAudit(){var active=subscribers.filter(function(s){return s.status==="subscribed";}), eligible=active.filter(hasConsent);return {active:active.length,eligible:eligible.length,missing:active.length-eligible.length,excluded:subscribers.length-active.length};}
  function renderReadiness(){var a=consentAudit(),root=$("nc-readiness");if(!root)return;root.innerHTML="";var providerText=benchmarkState&&benchmarkState.connected?"Connected · "+benchmarkState.list:(benchmarkState&&benchmarkState.missing?"Not connected · API credentials/configuration required":"Benchmark API connection not yet checked");var items=[["Provider",providerText],["Consent-cleared subscribers",a.eligible+" of "+a.active+" subscribed records"],["Missing consent evidence",String(a.missing)+" · excluded from every audience"],["Bulk delivery","Paused until provider setup, test checks and administrator release"]];items.forEach(function(item){var p=document.createElement("p");p.className="nc-muted";p.innerHTML="<strong>"+esc(item[0])+":</strong> "+esc(item[1]);root.appendChild(p);});}
  function audience(segment){var r=rulesFor(segment);return subscribers.filter(function(s){return matches(s,r);});}
  function dateLabel(v){return v?new Date(v).toLocaleString():"—";}
  async function benchmarkAction(action){
    var statusRoot=$("nc-benchmark-status"), buttons=[$("nc-benchmark-check"),$("nc-benchmark-sync"),$("nc-benchmark-unsubs")];
    buttons.forEach(function(b){if(b)b.disabled=true;});
    if(statusRoot)statusRoot.textContent=action==="status"?"Checking Benchmark connection…":"Processing a maximum of 25 records…";
    try{
      var offset=benchmarkOffsets[action]||0;
      var result=await sb.functions.invoke("benchmark-integration",{body:{action:action,offset:offset,limit:25}});
      if(result.error)throw result.error;
      var data=result.data||{};
      if(action==="status"){
        benchmarkState=data;
        if(statusRoot){
          if(data.diagnosticError)statusRoot.textContent="Benchmark discovery error: "+data.diagnosticError+" · No contacts were changed.";
          else if(data.connected)statusRoot.textContent="Connected to Benchmark · "+data.contactStructure+" · list: "+data.list+". Final campaign editing, test sends and release stay in Benchmark.";
          else if(data.credentialsValid&&data.discovered){
            var found=data.discovered;
            statusRoot.textContent="API credentials verified. Add these two Supabase Edge Function secrets: BENCHMARK_CONTACT_STRUCTURE_ID = "+(found.contactStructureId||"NOT FOUND")+"; BENCHMARK_LIST_ID = "+(found.listId||"NOT FOUND")+". Detected lists: "+(data.listOptions||[]).map(function(x){return x.name+" ("+x.id+")";}).join(", ");
          }else statusRoot.textContent="Not connected. Supabase secrets needed: "+(data.missing||[]).join(", ");
        }
        renderReadiness();
      }else{
        var count=Number(data.processed||0), next=Number(data.nextOffset||offset);
        benchmarkOffsets[action]=data.hasMore?next:0;
        try{localStorage.setItem(action==="sync_subscribers"?"it-benchmark-subscribers-offset":"it-benchmark-unsubscribes-offset",String(benchmarkOffsets[action]));}catch(e){}
        var summary=action==="sync_subscribers"?"Added "+(data.created||0)+" · already present "+(data.alreadyPresent||0)+" · processed "+count:"Unsubscribed in Benchmark "+(data.suppressed||0)+" · already inactive "+(data.alreadyInactive||0)+" · not found "+(data.notFound||0);
        if(statusRoot)statusRoot.textContent=summary+(data.hasMore?". Select the same action again to process the next batch.":" · batch complete.")+((data.errors||[]).length?" Errors: "+data.errors.join(" | "):"");
      }
    }catch(e){if(statusRoot)statusRoot.textContent="Benchmark action failed: "+(e.message||String(e));}
    finally{buttons.forEach(function(b){if(b)b.disabled=false;});}
  }
  function prepareBenchmarkTest(){
    var c=campaigns.find(function(x){return x.id===$("nc-test-campaign").value;});
    var email=$("nc-test-email").value.trim();
    if(!c){say("Choose a saved draft first.");return;}
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){say("Enter a valid test inbox address.");return;}
    var providerWindow=window.open("https://app.benchmarkemail.com/","_blank");
    var payload="Subject: [TEST] "+c.subject+"\nPreview: "+(c.preview_text||"")+"\n\n"+(c.body_text||"");
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(payload).then(function(){say("Campaign text copied. In the Benchmark tab, paste it into a draft, add links/images, preview desktop/mobile and plain text, then send a test to your verified inbox. Check links and the automatic unsubscribe footer. No subscribers were emailed.");}).catch(function(){say("Clipboard access failed. Copy content from Preview and use Benchmark's test email workflow.");});
    else say("Clipboard unavailable. Copy content from Preview and use Benchmark's test email workflow.");
    if(!providerWindow)say("Allow pop-ups for this site, then open Benchmark Email to continue the test workflow.");
  }
  function renderKpis(){
    var active=subscribers.filter(function(s){return s.status==="subscribed";}).length;
    var sent=campaigns.filter(function(c){return c.status==="sent";});
    var sentTotal=sent.reduce(function(n,c){return n+Number(c.sent_count||0);},0);
    var opened=sent.reduce(function(n,c){return n+Number(c.opened_count||0);},0);
    $("nc-total").textContent=subscribers.length;$("nc-active").textContent=active;$("nc-sent").textContent=sent.length;
    $("nc-open-rate").textContent=sentTotal?Math.min(100,opened/sentTotal*100).toFixed(1)+"%":"—";
  }
  function fillSelectors(){
    $("nc-campaign-segment").innerHTML='<option value="">Choose a segment</option>';
    segments.forEach(function(s){$("nc-campaign-segment").add(new Option(s.name+" · "+audience(s).length+" eligible",s.id));});
    $("nc-edition").innerHTML='<option value="">No linked edition</option>';
    editions.filter(function(e){return e.status!=="cancelled";}).forEach(function(e){$("nc-edition").add(new Option(e.edition_date+" · "+e.title,e.id));});
  }
  function renderSegments(){
    var root=$("nc-segments");root.textContent="";
    if(!segments.length){root.textContent="No saved segments yet.";return;}
    segments.forEach(function(s){var n=document.createElement("div");n.className="nc-row";n.innerHTML="<strong>"+esc(s.name)+"</strong><p class='nc-muted'>"+esc(s.description||"")+"</p><p class='nc-muted'>"+audience(s).length+" currently eligible subscribers</p>";root.appendChild(n);});
  }
  function renderSubscribers(){
    var root=$("nc-subscriber-list"), q=($("nc-subscriber-search").value||"").trim().toLowerCase();
    var rows=subscribers.filter(function(s){return [s.email,s.first_name,s.region,(s.tags||[]).join(" "),s.status].join(" ").toLowerCase().includes(q);}).slice(0,150);
    root.textContent="";
    if(!rows.length){root.textContent="No subscribers match this search.";return;}
    rows.forEach(function(s){
      var row=document.createElement("div");row.className="nc-row";
      row.innerHTML="<div class='nc-row-head'><strong>"+esc(s.first_name||s.email)+"</strong><span class='nc-pill'>"+esc(s.status)+"</span></div><p class='nc-muted'>"+esc(s.email)+" · "+esc(s.region||"Region not set")+"</p><p class='nc-muted'>Tags: "+esc((s.tags||[]).join(", ")||"None")+" · Consent: "+dateLabel(s.consent_at)+" · Source: "+esc(s.consent_source||"")+"</p>";
      if(s.status==="subscribed"){
        var btn=document.createElement("button");btn.type="button";btn.className="btn-xs";btn.textContent="Unsubscribe";
        btn.addEventListener("click",async function(){if(!window.confirm("Unsubscribe "+s.email+" from future IronTeal newsletters?"))return;btn.disabled=true;var r=await sb.from("newsletter_subscribers").update({status:"unsubscribed"}).eq("id",s.id);if(r.error){say("Could not update subscriber: "+r.error.message);btn.disabled=false;return;}say("Subscriber unsubscribed.");await load();});
        row.appendChild(btn);
      }
      root.appendChild(row);
    });
    if(subscribers.length>150)root.appendChild(document.createTextNode("Showing first 150 matches. Use search to narrow the list."));
  }
  function pct(a,b){return b?Math.min(100,100*a/b).toFixed(1)+"%":"—";}
  function previewCampaign(c){
    var w=window.open("","_blank","width=760,height=900");
    if(!w){say("Allow pop-ups to open the newsletter preview.");return;}
    function safe(v){return String(v||"").replace(/[&<>"']/g,function(ch){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch];});}
    var paragraphs=String(c.body_text||"").split(String.fromCharCode(10)+String.fromCharCode(10)).map(function(p){return "<p>"+safe(p).split(String.fromCharCode(10)).join("<br>")+"</p>";}).join("");
    w.document.write("<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width'><title>"+safe(c.subject)+" · IronTeal preview</title><style>body{margin:0;background:#f1f5f3;color:#172b26;font:15px/1.7 Arial,sans-serif}.mail{max-width:640px;margin:32px auto;background:#fff;padding:32px;border-radius:12px}.brand{font-size:12px;letter-spacing:.12em;color:#58716a;font-weight:bold}.preview{color:#667771;font-size:13px}.content p{margin:0 0 18px}@media(max-width:680px){.mail{margin:0;padding:22px;border-radius:0}}</style></head><body><main class='mail'><div class='brand'>IRONTEAL NEWSLETTER</div><p class='preview'>"+safe(c.preview_text)+"</p><h1>"+safe(c.subject)+"</h1><div class='content'>"+paragraphs+"</div><hr><small>This is an administrator preview. No email has been sent.</small></main></body></html>");
    w.document.close();
  }
  function renderCampaigns(){
    var root=$("nc-campaigns");root.textContent="";
    if(!campaigns.length){root.textContent="No campaigns created yet.";return;}
    campaigns.forEach(function(c){
      var card=document.createElement("article");card.className="nc-row";
      var openRate=pct(c.opened_count,c.delivered_count||c.sent_count), clickRate=pct(c.clicked_count,c.delivered_count||c.sent_count);
      card.innerHTML="<div class='nc-row-head'><div><strong>"+esc(c.name)+"</strong><p class='nc-muted'>"+esc(c.subject)+" · "+dateLabel(c.created_at)+"</p></div><span class='nc-pill'>"+esc(c.status)+"</span></div>"+
        "<div class='nc-table-wrap'><table class='nc-table'><tr><th>Recipients</th><th>Sent</th><th>Delivered</th><th>Bounced</th><th>Opens</th><th>Clicks</th></tr><tr><td>"+Number(c.recipients_count||0)+"</td><td>"+Number(c.sent_count||0)+"</td><td>"+Number(c.delivered_count||0)+"</td><td>"+Number(c.bounced_count||0)+"</td><td>"+Number(c.opened_count||0)+" ("+openRate+")</td><td>"+Number(c.clicked_count||0)+" ("+clickRate+")</td></tr></table></div>"+
        "<p class='nc-muted'>Scheduled: "+dateLabel(c.scheduled_at)+" · Sent: "+dateLabel(c.sent_at)+"</p>"+(c.last_error?"<p class='nc-muted'>Last error: "+esc(c.last_error)+"</p>":"");
      var actions=document.createElement("div");actions.className="nc-actions";
      var preview=document.createElement("button");preview.type="button";preview.className="btn alt";preview.textContent="Preview email";preview.addEventListener("click",function(){previewCampaign(c);});actions.appendChild(preview);
      if(c.status==="draft"){
        var prepare=document.createElement("button");prepare.type="button";prepare.className="btn alt";prepare.textContent="Prepare audience";prepare.addEventListener("click",function(){prepareAudience(c,prepare);});actions.appendChild(prepare);
      }
      if(c.status==="queued"||c.status==="sending"||c.status==="failed"){
        var send=document.createElement("button");send.type="button";send.className="btn";send.disabled=true;send.textContent="Delivery paused · provider setup required";send.title="Email sending remains disabled until an approved provider is connected, consent audit passes and the administrator enables delivery.";
        actions.appendChild(send);
      }
      if(c.status==="draft"||c.status==="queued"){
        var cancel=document.createElement("button");cancel.type="button";cancel.className="btn-xs";cancel.textContent="Cancel";cancel.addEventListener("click",async function(){cancel.disabled=true;var r=await sb.from("newsletter_campaigns").update({status:"cancelled"}).eq("id",c.id);if(r.error)say(r.error.message);else await load();});actions.appendChild(cancel);
      }
      card.appendChild(actions);root.appendChild(card);
    });
  }
  async function prepareAudience(c,btn){
    btn.disabled=true;say("Creating a fixed recipient snapshot…");
    var seg=segments.find(function(s){return s.id===c.segment_id;});if(!seg){say("The campaign segment is missing.");btn.disabled=false;return;}
    var recipients=audience(seg);
    if(!recipients.length){say("This segment has no currently subscribed recipients. No email has been sent.");btn.disabled=false;return;}
    for(var i=0;i<recipients.length;i+=400){
      var chunk=recipients.slice(i,i+400).map(function(s){return {campaign_id:c.id,subscriber_id:s.id,email_snapshot:s.email,first_name_snapshot:s.first_name||"",status:"pending"};});
      var ins=await sb.from("newsletter_campaign_recipients").insert(chunk);
      if(ins.error){say("Could not prepare recipients: "+ins.error.message);btn.disabled=false;return;}
    }
    var upd=await sb.from("newsletter_campaigns").update({status:"queued",recipients_count:recipients.length,last_error:""}).eq("id",c.id);
    if(upd.error){say("Recipients were prepared but campaign status could not be updated: "+upd.error.message);btn.disabled=false;return;}
    say("Audience snapshot prepared: "+recipients.length+" opted-in subscribers. No email has been sent yet.");await load();
  }
  async function sendBatch(c,btn){
    if(!window.confirm("Send the next batch for '"+c.name+"' to the already prepared, opted-in recipient snapshot?"))return;
    btn.disabled=true;say("Sending the next newsletter batch…");
    try{
      var result=await sb.functions.invoke("newsletter-delivery",{body:{action:"send",campaign_id:c.id}});
      if(result.error)throw result.error;
      var data=result.data||{};say(data.message||("Batch processed: "+(data.processed||0)+" · remaining: "+(data.remaining||0)));
      await load();
    }catch(e){say("Delivery did not complete: "+(e.message||String(e)));}
    btn.disabled=false;
  }
  async function load(){
    say("Loading subscribers, segments, editions and campaign history…");
    var results=await Promise.all([
      sb.from("newsletter_subscribers").select("id,email,first_name,region,tags,status,consent_at,consent_source,token,created_at").order("created_at",{ascending:false}).limit(10000),
      sb.from("newsletter_segments").select("*").order("created_at",{ascending:false}),
      sb.from("newsletter_editions").select("id,edition_date,title,status").order("edition_date",{ascending:false}).limit(200),
      sb.from("newsletter_campaigns").select("*").order("created_at",{ascending:false}).limit(100)
    ]);
    for(var i=0;i<results.length;i++){if(results[i].error){say("Could not load campaign data: "+results[i].error.message);return;}}
    subscribers=results[0].data||[];segments=results[1].data||[];editions=results[2].data||[];campaigns=results[3].data||[];
    renderKpis();renderReadiness();fillSelectors();renderSegments();renderSubscribers();renderCampaigns();var tc=$("nc-test-campaign");if(tc){tc.innerHTML='<option value="">Choose a saved draft</option>';campaigns.filter(function(c){return c.status==="draft";}).forEach(function(c){tc.add(new Option(c.name+" · "+c.subject,c.id));});}say("Newsletter Studio ready · "+subscribers.length+" subscriber records · "+campaigns.length+" campaigns.");
  }
  $("nc-subscriber-form").addEventListener("submit",async function(e){
    e.preventDefault();if(!$("nc-consent").checked){say("Explicit opt-in confirmation is required.");return;}
    var email=$("nc-email").value.trim().toLowerCase();
    var exists=subscribers.some(function(s){return s.email.toLowerCase()===email;});
    if(exists){say("That email is already on the list. Existing consent and unsubscribe status were not changed.");return;}
    var btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;
    var r=await sb.from("newsletter_subscribers").insert({email:email,first_name:$("nc-first-name").value.trim(),region:$("nc-region").value.trim(),tags:tags($("nc-tags").value),status:"subscribed",consent_at:new Date().toISOString(),consent_source:$("nc-consent-source").value.trim(),source:$("nc-consent-source").value.trim()});
    btn.disabled=false;if(r.error){say("Could not add subscriber: "+r.error.message);return;}e.currentTarget.reset();say("Subscriber added with explicit opt-in record.");await load();
  });
  $("nc-import").addEventListener("click",async function(){
    var file=$("nc-csv").files[0];if(!file){say("Choose a CSV file first.");return;}
    if(!$("nc-consent").checked){say("Confirm the imported list consists only of explicitly opted-in contacts.");return;}
    if(!window.confirm("Import only contacts who explicitly opted in to IronTeal newsletters? Non-consenting, purchased or scraped contacts must not be imported."))return;
    var btn=$("nc-import");btn.disabled=true;
    try{
      var raw=await file.text(), rows=csvRows(raw);if(rows.length<2)throw new Error("CSV needs a header row and at least one subscriber.");
      var headers=rows.shift().map(function(x){return x.trim().toLowerCase();}), ix={};headers.forEach(function(h,i){ix[h]=i;});
      if(ix.email===undefined)throw new Error("CSV must contain an email column.");
      var existing={};subscribers.forEach(function(s){existing[s.email.toLowerCase()]=1;});
      var prepared=[], skipped=0;
      rows.forEach(function(row){var email=String(row[ix.email]||"").trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||existing[email]){skipped++;return;}existing[email]=1;prepared.push({email:email,first_name:ix.first_name===undefined?"":String(row[ix.first_name]||"").trim(),region:ix.region===undefined?"":String(row[ix.region]||"").trim(),tags:ix.tags===undefined?[]:tags(row[ix.tags]),status:"subscribed",consent_at:new Date().toISOString(),consent_source:$("nc-consent-source").value.trim(),source:$("nc-consent-source").value.trim()});});
      for(var i=0;i<prepared.length;i+=300){var ins=await sb.from("newsletter_subscribers").insert(prepared.slice(i,i+300));if(ins.error)throw ins.error;}
      say("CSV import complete: "+prepared.length+" new subscribers added; "+skipped+" invalid or existing rows skipped.");$("nc-csv").value="";await load();
    }catch(err){say("CSV import stopped: "+(err.message||String(err)));}finally{btn.disabled=false;}
  });
  $("nc-segment-form").addEventListener("submit",async function(e){
    e.preventDefault();var name=$("nc-segment-name").value.trim();var rules={region:$("nc-segment-region").value.trim(),tag:$("nc-segment-tag").value.trim()};
    var r=await sb.from("newsletter_segments").insert({name:name,description:$("nc-segment-description").value.trim(),rules:rules});
    if(r.error){say("Could not save segment: "+r.error.message);return;}e.currentTarget.reset();await load();
  });
  $("nc-campaign-form").addEventListener("submit",async function(e){
    e.preventDefault();var body=$("nc-body").value.trim(),segment=$("nc-campaign-segment").value;
    if(!segment){say("Choose a saved audience segment.");return;}
    var scheduled=$("nc-scheduled").value?new Date($("nc-scheduled").value).toISOString():null;
    var btn=e.currentTarget.querySelector('button[type="submit"]');btn.disabled=true;
    var r=await sb.from("newsletter_campaigns").insert({name:$("nc-campaign-name").value.trim(),edition_id:$("nc-edition").value||null,segment_id:segment,subject:$("nc-subject").value.trim(),preview_text:$("nc-preview").value.trim(),body_text:body,status:"draft",scheduled_at:scheduled,created_by:session.user.id});
    btn.disabled=false;if(r.error){say("Could not save campaign: "+r.error.message);return;}e.currentTarget.reset();say("Campaign draft saved. Prepare the audience to create a fixed send list.");await load();
  });
  $("nc-subscriber-search").addEventListener("input",renderSubscribers);
  $("nc-refresh").addEventListener("click",load);
  if($("nc-test-send"))$("nc-test-send").addEventListener("click",prepareBenchmarkTest);
  if($("nc-benchmark-check"))$("nc-benchmark-check").addEventListener("click",function(){benchmarkAction("status");});
  if($("nc-benchmark-sync"))$("nc-benchmark-sync").addEventListener("click",function(){benchmarkAction("sync_subscribers");});
  if($("nc-benchmark-unsubs"))$("nc-benchmark-unsubs").addEventListener("click",function(){if(window.confirm("Sync IronTeal unsubscribes to Benchmark? Active Benchmark contacts will be marked inactive and cannot be reactivated through its API."))benchmarkAction("sync_unsubscribes");});
  RMS.session().then(async function(s){if(!s){say("Admin sign-in required.");return;}session=s;var p=await RMS.profile(s.user.id);if(!p||p.role!=="admin"){say("Administrator access is required.");return;}await load();benchmarkAction("status");}).catch(function(e){say("Could not verify admin session: "+e.message);});
})();