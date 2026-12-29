(function(){
"use strict";
var db=window.RMS&&RMS.init(),statusEl=document.getElementById("global-moderation-status");
var queueEl=document.getElementById("global-moderation-queue"),historyEl=document.getElementById("global-moderation-history");
var refreshButton=document.getElementById("global-moderation-refresh"),channel=null,profiles={},rooms={};
function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined&&text!==null)n.textContent=text;return n;}
function status(value){statusEl.textContent=value||"";}
function name(id){var p=profiles[id]||{};return p.full_name||p.username||"IronTeal member";}
function date(value){if(!value)return "";var d=new Date(value);return Number.isNaN(d.getTime())?"":d.toLocaleString();}
async function loadProfiles(ids){
 var missing=Array.from(new Set(ids)).filter(function(id){return id&&!profiles[id];});
 if(!missing.length)return;
 var r=await db.from("profiles").select("id,full_name,username,role").in("id",missing);
 if(!r.error)(r.data||[]).forEach(function(p){profiles[p.id]=p;});
}
async function loadRooms(ids){
 var missing=Array.from(new Set(ids)).filter(function(id){return id&&!rooms[id];});
 if(!missing.length)return;
 var r=await db.from("global_conversation_rooms").select("id,name").in("id",missing);
 if(!r.error)(r.data||[]).forEach(function(x){rooms[x.id]=x.name;});
}
async function reviewReport(reportId,nextStatus){
 var r=await db.rpc("global_review_conversation_report",{p_report_id:reportId,p_status:nextStatus});
 if(r.error)throw new Error(r.error.message||"Report status could not be updated.");
}
async function moderateMessage(messageId,action,reason){
 var r=await db.rpc("global_moderate_conversation_message",{p_message_id:messageId,p_action:action,p_reason:reason||""});
 if(r.error)throw new Error(r.error.message||"Message moderation action failed.");
}
function renderQueue(reports,messages){
 queueEl.replaceChildren();
 if(!reports.length){queueEl.append(el("p","moderation-empty","No open reports. No messages currently require review."));return;}
 var byId={};messages.forEach(function(m){byId[m.id]=m;});
 reports.forEach(function(report){
  var message=byId[report.message_id],card=el("article","moderation-card");
  var header=el("header"),title=el("strong","","REPORT · "+report.reason.replace(/_/g," ").toUpperCase());
  var stamp=el("time","",date(report.created_at));header.append(title,stamp);card.append(header);
  card.append(el("p","moderation-meta","Reported by "+name(report.reporter_id)));
  if(message){
   card.append(el("p","moderation-meta","Message by "+name(message.author_id)+" · "+(rooms[message.room_id]||"Conversation room")+" · "+message.status));
   card.append(el("p","reported-message",message.body));
  }else card.append(el("p","reported-message","The reported message is no longer available."));
  if(report.details)card.append(el("p","moderation-meta","Reporter details: "+report.details));
  var note=el("textarea","moderation-note");note.maxLength=1000;note.placeholder="Moderator note (required for hide or remove actions)";note.setAttribute("aria-label","Moderator note");
  var actions=el("div","moderation-actions");
  function actionButton(label,action,fn){var b=el("button","",label);b.type="button";b.dataset.action=action;b.addEventListener("click",fn);actions.append(b);}
  function run(action){return async function(){
   var reason=note.value.trim();
   if((action==="hide"||action==="remove")&&reason.length<3){status("Add a short reason before hiding or removing a message.");note.focus();return;}
   if(action==="remove"&&!window.confirm("Remove this message from the global conversation? The action will be recorded."))return;
   try{
    if(action==="hide"||action==="remove"||action==="restore")await moderateMessage(report.message_id,action,reason);
    await reviewReport(report.id,"actioned");
    status("Moderation action recorded.");await refresh();
   }catch(error){status(error.message||"Moderation action failed.");}
  };}
  if(message&&message.status==="visible"){
   actionButton("Hide message","hide",run("hide"));
   actionButton("Remove message","remove",run("remove"));
  }else if(message&&message.status==="hidden"){
   actionButton("Restore message","restore",run("restore"));
   actionButton("Remove message","remove",run("remove"));
  }else{
   actionButton("Mark reviewed","review",async function(){try{await reviewReport(report.id,"reviewed");status("Report marked reviewed.");await refresh();}catch(e){status(e.message);}});
  }
  actionButton("Dismiss report","dismiss",async function(){try{await reviewReport(report.id,"dismissed");status("Report dismissed.");await refresh();}catch(e){status(e.message);}});
  card.append(note,actions);queueEl.append(card);
 });
}
function renderHistory(events,messages){
 historyEl.replaceChildren();
 if(!events.length){historyEl.append(el("p","moderation-empty","No moderation actions have been recorded yet."));return;}
 var map={};messages.forEach(function(m){map[m.id]=m;});
 events.forEach(function(event){
  var m=map[event.message_id],row=el("article","moderation-event");
  row.append(el("strong","",event.action.toUpperCase()+" · "+(rooms[m&&m.room_id]||"Conversation")));
  row.append(el("p","",m?m.body:"Message content unavailable"));
  row.append(el("small","",name(event.moderator_id)+" · "+event.previous_status+" → "+event.new_status+" · "+date(event.created_at)+(event.reason?" · "+event.reason:"")));
  historyEl.append(row);
 });
}
async function refresh(){
 if(!db)return;
 status("Refreshing moderation queue…");
 var reports=await db.from("global_conversation_reports").select("id,message_id,reporter_id,reason,details,status,created_at").eq("status","open").order("created_at",{ascending:true}).limit(100);
 if(reports.error){status("Reports could not load: "+reports.error.message);return;}
 var reportRows=reports.data||[],messageIds=reportRows.map(function(x){return x.message_id;});
 var messageRows=[];
 if(messageIds.length){
  var m=await db.from("global_conversation_messages").select("id,room_id,author_id,body,status,created_at").in("id",messageIds);
  if(m.error){status("Reported messages could not load: "+m.error.message);return;}messageRows=m.data||[];
 }
 var events=await db.from("global_conversation_moderation_events").select("id,message_id,moderator_id,action,previous_status,new_status,reason,created_at").order("created_at",{ascending:false}).limit(40);
 if(events.error){status("Moderation history could not load: "+events.error.message);return;}
 var historyMessages=[];
 var historyIds=(events.data||[]).map(function(x){return x.message_id;}).filter(function(id){return !messageIds.includes(id);});
 if(historyIds.length){var hm=await db.from("global_conversation_messages").select("id,room_id,author_id,body,status").in("id",historyIds);if(!hm.error)historyMessages=hm.data||[];}
 var allMessages=messageRows.concat(historyMessages);
 await Promise.all([loadProfiles(reportRows.map(function(x){return x.reporter_id;}).concat(allMessages.map(function(x){return x.author_id;})).concat((events.data||[]).map(function(x){return x.moderator_id;}))),loadRooms(allMessages.map(function(x){return x.room_id;}))]);
 renderQueue(reportRows,messageRows);renderHistory(events.data||[],allMessages);
 status(reportRows.length+" open report"+(reportRows.length===1?"":"s")+" · refreshed "+new Date().toLocaleTimeString());
}
async function init(){
 if(!db){status("Supabase is unavailable.");return;}
 var access=await db.rpc("global_conversation_can_moderate");
 if(access.error||!access.data){status("This workspace is restricted to IronTeal editors and admins.");queueEl.replaceChildren(el("p","moderation-empty","Moderator access could not be verified."));return;}
 await refresh();
 channel=db.channel("it-global-moderation-queue")
  .on("postgres_changes",{event:"*",schema:"public",table:"global_conversation_reports"},function(){refresh();})
  .subscribe();
}
refreshButton.addEventListener("click",refresh);
init().catch(function(error){status("Moderation workspace could not start: "+(error&&error.message||"Please refresh."));});
window.addEventListener("beforeunload",function(){if(channel&&db)db.removeChannel(channel);});
})();