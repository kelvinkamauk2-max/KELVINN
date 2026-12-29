(function(){
"use strict";
var statusEl=document.getElementById("mod-status"),queue=document.getElementById("mod-queue"),audit=document.getElementById("mod-audit");
var sb=null,user=null,role="",reports=[],filter="open";
function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function say(s){statusEl.textContent=s;}
function date(s){var d=new Date(s);return isNaN(d.getTime())?"":d.toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short"});}
function discussion(r){return r.discussion||r.living_globe_discussions||null;}
function button(label,fn,style){var b=el("button",style||"btn alt",label);b.type="button";b.addEventListener("click",fn);return b;}
async function invoke(action,r,note){
 if(!user||(role!=="editor"&&role!=="admin")){say("Moderator access is required.");return;}
 var b=document.activeElement;if(b&&b.tagName==="BUTTON")b.disabled=true;
 var result=await sb.rpc("moderate_living_globe_discussion",{p_discussion_id:r.discussion_id,p_report_id:r.id,p_action:action,p_note:(note||"").trim().slice(0,1000)});
 if(b&&b.tagName==="BUTTON")b.disabled=false;
 if(result.error){say("Action not completed: "+result.error.message);return;}
 say("Moderation action recorded: "+action.replace(/_/g," ")+".");await refresh();
}
function render(){
 queue.replaceChildren();
 var rows=reports.filter(function(r){return filter==="all"||r.status===filter;});
 if(!rows.length){queue.append(el("p","it-mod-empty","No reports in this view."));return;}
 rows.forEach(function(r){
  var d=discussion(r)||{},card=el("article","it-mod-card"),head=el("div","it-mod-card-head"),left=el("div");
  left.append(el("div","it-mod-meta",(d.topic||"General")+" · "+(d.region_label||"Global")+" · "+date(d.created_at||r.created_at)));
  left.append(el("h3","",d.author_name||"IronTeal reader"));head.append(left,el("span","it-mod-reason",r.reason||"other"));card.append(head);
  card.append(el("div","it-mod-content",d.body||"Post content is unavailable or hidden."));
  card.append(el("div","it-mod-meta","Report "+r.status+" · submitted "+date(r.created_at)+" · post status "+(d.status||"unknown")));
  if(r.details)card.append(el("p","it-mod-details","Reporter details: "+r.details));
  var note=el("textarea","it-mod-note");note.maxLength=1000;note.placeholder="Optional private moderator note (recorded in the audit trail)";
  var actions=el("div","it-mod-actions");
  if(r.status==="open")actions.append(button("Start review",function(){invoke("review_report",r,note.value);}));
  if(d.status==="visible")actions.append(button("Hide post",function(){if(confirm("Hide this post from the public Living Globe?"))invoke("hide_post",r,note.value);}));
  if(d.status==="hidden"||d.status==="removed")actions.append(button("Restore post",function(){if(confirm("Restore this post to the public Living Globe?"))invoke("restore_post",r,note.value);}));
  if(d.status!=="removed")actions.append(button("Remove post",function(){if(confirm("Remove this post from public view? It remains recoverable by moderators."))invoke("remove_post",r,note.value);},"btn alt"));
  if(r.status==="open"||r.status==="reviewing"){actions.append(button("Resolve report",function(){invoke("resolve_report",r,note.value);}));actions.append(button("Dismiss report",function(){invoke("dismiss_report",r,note.value);},"btn alt"));}
  card.append(note,actions);queue.append(card);
 });
}
async function refresh(){
 if(!sb)return;say("Refreshing private moderation queue…");
 var q=await sb.from("living_globe_discussion_reports").select("id,discussion_id,reporter_id,reason,details,status,created_at,discussion:living_globe_discussions(id,author_id,author_name,body,status,topic,region_label,created_at)").order("created_at",{ascending:false}).limit(200);
 if(q.error){say("Moderation queue unavailable. Apply the reviewed discussion migration before activation. "+q.error.message);queue.replaceChildren(el("p","it-mod-empty","The private moderation queue is not available yet."));return;}
 reports=q.data||[];
 document.getElementById("mod-open-count").textContent=reports.filter(function(x){return x.status==="open";}).length;
 document.getElementById("mod-review-count").textContent=reports.filter(function(x){return x.status==="reviewing";}).length;
 document.getElementById("mod-resolved-count").textContent=reports.filter(function(x){return x.status==="resolved";}).length;
 render();say("Moderator workspace ready · "+reports.length+" reports loaded.");
 var a=await sb.from("living_globe_discussion_moderation_actions").select("id,discussion_id,report_id,moderator_id,action,note,created_at").order("created_at",{ascending:false}).limit(50);
 audit.replaceChildren();
 if(a.error){audit.append(el("p","it-mod-empty","Audit history will appear after migration 48 is applied."));return;}
 if(!a.data||!a.data.length){audit.append(el("p","it-mod-empty","No moderation actions have been recorded yet."));return;}
 a.data.forEach(function(x){var row=el("div","it-mod-audit-row");row.append(el("strong","",x.action.replace(/_/g," ")),document.createTextNode(" · "+date(x.created_at)+" · moderator "+x.moderator_id));if(x.note)row.append(el("div","",x.note));audit.append(row);});
}
async function init(){
 if(!window.SUPABASE_URL||!window.SUPABASE_ANON_KEY||!window.supabase){say("Supabase is not configured.");return;}
 sb=window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY);
 var s=await sb.auth.getSession();user=s.data&&s.data.session?s.data.session.user:null;
 if(!user){say("Sign in with an editor or admin account.");return;}
 var p=await sb.from("profiles").select("role").eq("id",user.id).maybeSingle();role=p.data&&p.data.role||"";
 if(p.error||(role!=="editor"&&role!=="admin")){say("This workspace is restricted to editors and admins.");return;}
 await refresh();
 sb.auth.onAuthStateChange(function(_event,session){user=session?session.user:null;if(!user){say("Session ended. Sign in again.");queue.replaceChildren();}});
}
document.querySelectorAll("[data-filter]").forEach(function(b){b.addEventListener("click",function(){filter=b.getAttribute("data-filter");document.querySelectorAll("[data-filter]").forEach(function(x){x.setAttribute("aria-pressed",String(x===b));});render();});});
document.getElementById("mod-refresh").addEventListener("click",refresh);
document.getElementById("moderation-logout").addEventListener("click",async function(e){e.preventDefault();if(sb)await sb.auth.signOut();location.href="index.html";});
init();
})();