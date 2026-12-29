(function(){
"use strict";
var db=window.RMS&&RMS.init(),user=null,isAdmin=false,canPost=false,rooms=[],activeRoom=null,channel=null,offset=0,pageSize=40,blockedIds={};
var roomList=document.getElementById("gd-room-list"),feed=document.getElementById("gd-feed"),statusEl=document.getElementById("gd-status"),composeWrap=document.getElementById("gd-compose-wrap"),signinPrompt=document.getElementById("gd-signin-prompt"),form=document.getElementById("gd-compose"),messageInput=document.getElementById("gd-message"),sendButton=document.getElementById("gd-send"),loadMore=document.getElementById("gd-load-more"),moderation=document.getElementById("gd-moderation"),reportQueue=document.getElementById("gd-report-queue"),auditLog=document.getElementById("gd-audit-log");
function el(tag,cls,txt){var n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n;}
function status(message){statusEl.textContent=message||"";}
function dateLabel(value){var d=new Date(value);return isNaN(d.getTime())?"":d.toLocaleString(undefined,{day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit"});}
function initials(value){return String(value||"IT").trim().split(/\s+/).slice(0,2).map(function(x){return x.charAt(0).toUpperCase();}).join("")||"IT";}
function safeAvatar(url){return /^https:\/\//i.test(url||"")?url:"";}
function setConnection(label,note){document.getElementById("gd-connection").textContent=label;document.getElementById("gd-connection-note").textContent=note;}
function renderRooms(){
 roomList.replaceChildren();
 rooms.forEach(function(room){
  var b=el("button","gd-room-button");b.type="button";b.setAttribute("aria-current",String(activeRoom&&activeRoom.id===room.id));
  b.appendChild(el("strong","",room.title));b.appendChild(el("small","",room.description||"Open discussion"));
  b.addEventListener("click",function(){if(activeRoom&&activeRoom.id===room.id)return;selectRoom(room);});
  roomList.appendChild(b);
 });
}
function renderMessage(message){
 var card=el("article","gd-post");card.dataset.messageId=message.id;
 var head=el("div","gd-post-head"),avatarUrl=safeAvatar(message.author_avatar_url),avatar;
 if(avatarUrl){avatar=el("img","gd-avatar");avatar.src=avatarUrl;avatar.alt="";avatar.loading="lazy";avatar.onerror=function(){var f=el("span","gd-avatar gd-avatar-fallback",initials(message.author_display_name));avatar.replaceWith(f);};}
 else avatar=el("span","gd-avatar gd-avatar-fallback",initials(message.author_display_name));
 head.appendChild(avatar);
 var by=el("div","gd-post-by");by.appendChild(el("strong","",message.author_display_name||"IronTeal member"));
 by.appendChild(el("small","",(message.author_username?"@"+message.author_username+" · ":"")+dateLabel(message.created_at)+(message.edited_at?" · edited":"")));
 head.appendChild(by);card.appendChild(head);
 var body=el("p","gd-post-body"+(message.deleted_at?" gd-deleted":""));
 body.textContent=message.deleted_at?"This member removed their message.":message.body;card.appendChild(body);
 var actions=el("div","gd-post-meta");
 if(user&&message.author_id===user.id&&!message.deleted_at&&message.moderation_status==="visible"){
  var remove=el("button","","Delete your post");remove.type="button";remove.addEventListener("click",async function(){
   if(!confirm("Remove this post from the public discussion?"))return;
   remove.disabled=true;var r=await db.from("global_discussion_messages").update({deleted_at:new Date().toISOString()}).eq("id",message.id).eq("author_id",user.id);
   if(r.error){status("Could not remove your post: "+r.error.message);remove.disabled=false;}else{status("Your post was removed.");await loadFeed(true);}
  });actions.appendChild(remove);
 }
 if(canPost&&user&&message.author_id!==user.id&&!blockedIds[message.author_id]&&message.moderation_status==="visible"){
  var report=el("button","","Report");report.type="button";report.addEventListener("click",function(){showReportForm(card,message);});
  var block=el("button","gd-danger","Block member");block.type="button";block.addEventListener("click",async function(){
   if(!confirm("Block this member in Global Discussion? Their posts will be hidden from your view. This does not change private-message settings."))return;
   block.disabled=true;var r=await db.from("global_discussion_blocks").insert({blocker_id:user.id,blocked_id:message.author_id});
   if(r.error){status("Could not block this member: "+r.error.message);block.disabled=false;return;}
   blockedIds[message.author_id]=true;status("Member blocked in Global Discussion only.");await loadFeed(true);
  });
  actions.appendChild(report);actions.appendChild(block);
 }
 if(isAdmin){
  ["hidden","visible","removed"].forEach(function(next){
   var label=next==="visible"?"Restore":next==="hidden"?"Hide":"Remove";
   if(message.moderation_status===next)return;
   var mod=el("button",next==="removed"?"gd-danger":"",label);mod.type="button";
   mod.addEventListener("click",async function(){
    var note=prompt("Optional moderation note (saved to the audit log):","")||"";
    mod.disabled=true;var r=await db.rpc("moderate_global_discussion_message",{target_message:message.id,next_status:next,moderation_note:note});
    if(r.error){status("Moderation action failed: "+r.error.message);mod.disabled=false;return;}
    status("Moderation action recorded.");await loadFeed(true);await loadReports();await loadAuditLog();await loadAudit();
   });actions.appendChild(mod);
  });
 }
 if(actions.children.length)card.appendChild(actions);
 return card;
}
function showReportForm(card,message){
 if(card.querySelector(".gd-report-form"))return;
 var f=el("form","gd-report-form"),reason=document.createElement("select"),details=document.createElement("textarea"),submit=el("button","","Send report");
 [["spam","Spam"],["harassment","Harassment"],["hate","Hate or abuse"],["misinformation","Potential misinformation"],["threat","Threat"],["other","Other"]].forEach(function(item){var o=document.createElement("option");o.value=item[0];o.textContent=item[1];reason.appendChild(o);});
 details.maxLength=1000;details.placeholder="Optional context for the moderators";details.setAttribute("aria-label","Report details");submit.type="submit";
 f.appendChild(reason);f.appendChild(details);f.appendChild(submit);
 f.addEventListener("submit",async function(e){e.preventDefault();submit.disabled=true;var r=await db.from("global_discussion_reports").insert({message_id:message.id,reporter_id:user.id,reason:reason.value,details:details.value.trim()});
  if(r.error){status(/duplicate|unique/i.test(r.error.message)?"You have already reported this post.":"Report could not be sent: "+r.error.message);submit.disabled=false;return;}
  f.replaceWith(el("p","gd-muted","Report sent to the moderation team. Thank you."));status("Report submitted privately.");
 });
 card.appendChild(f);details.focus();
}
function renderFeed(rows,append){
 if(!append)feed.replaceChildren();
 if(!rows.length&&!append){feed.appendChild(el("p","gd-muted","No posts in this room yet. Start the first real conversation."));return;}
 rows.forEach(function(message){if(!blockedIds[message.author_id])feed.appendChild(renderMessage(message));});
}
async function loadFeed(reset){
 if(!activeRoom||!db)return;
 if(reset){offset=0;loadMore.hidden=true;}
 var start=offset,r=await db.from("global_discussion_messages")
  .select("id,room_id,author_id,author_display_name,author_username,author_avatar_url,body,moderation_status,created_at,edited_at,deleted_at")
  .eq("room_id",activeRoom.id).order("created_at",{ascending:false}).range(start,start+pageSize-1);
 if(r.error){status("Discussion feed could not load. "+r.error.message);return;}
 var rows=r.data||[];
 if(reset){renderFeed(rows,false);}else renderFeed(rows,true);
 offset+=r.data.length;
 loadMore.hidden=r.data.length<pageSize;
 document.getElementById("gd-message-count").textContent=offset+" loaded";
}
async function loadAudit(){
 if(!isAdmin||!auditLog)return;
 var r=await db.from("global_discussion_moderation_actions").select("id,message_id,moderator_id,action,note,created_at").order("created_at",{ascending:false}).limit(30);
 auditLog.replaceChildren();
 if(r.error){auditLog.appendChild(el("p","gd-muted","Audit history unavailable: "+r.error.message));return;}
 if(!r.data.length){auditLog.appendChild(el("p","gd-muted","No moderation actions have been recorded yet."));return;}
 r.data.forEach(function(item){var row=el("div","gd-audit-row");row.appendChild(el("strong","",item.action.toUpperCase()+" · "+dateLabel(item.created_at)));row.appendChild(el("small","","Message "+item.message_id+" · Moderator "+item.moderator_id));if(item.note)row.appendChild(el("p","",item.note));auditLog.appendChild(row);});
}
async function loadAuditLog(){
 if(!isAdmin)return;
 var target=document.getElementById("gd-audit-entries");
 var r=await db.from("global_discussion_moderation_actions").select("id,message_id,moderator_id,action,note,created_at").order("created_at",{ascending:false}).limit(50);
 if(r.error){target.replaceChildren(el("p","gd-muted","Audit log unavailable: "+r.error.message));return;}
 target.replaceChildren();
 if(!r.data.length){target.appendChild(el("p","gd-muted","No moderation actions have been recorded."));return;}
 r.data.forEach(function(item){
  var row=el("article","gd-report-row");
  row.appendChild(el("strong","",item.action.toUpperCase()+" · "+dateLabel(item.created_at)));
  row.appendChild(el("p","gd-muted","Message "+item.message_id+" · Moderator "+item.moderator_id));
  if(item.note)row.appendChild(el("p","",item.note));
  target.appendChild(row);
 });
}
async function loadReports(){
 if(!isAdmin)return;
 var r=await db.from("global_discussion_reports").select("id,message_id,reporter_id,reason,details,status,created_at").in("status",["open","reviewing"]).order("created_at",{ascending:true}).limit(50);
 if(r.error){reportQueue.replaceChildren(el("p","gd-muted","Moderation queue unavailable: "+r.error.message));return;}
 reportQueue.replaceChildren();
 if(!r.data.length){reportQueue.appendChild(el("p","gd-muted","No open reports. The queue is clear."));return;}
 var ids=r.data.map(function(x){return x.message_id;}),mr=await db.from("global_discussion_messages").select("id,body,author_display_name,author_username,moderation_status").in("id",ids);
 var byId={};(mr.data||[]).forEach(function(m){byId[m.id]=m;});
 r.data.forEach(function(report){
  var row=el("article","gd-report-row"),m=byId[report.message_id]||{};
  row.appendChild(el("strong","",report.reason.toUpperCase()+" · "+(m.author_display_name||"Member")+" · "+dateLabel(report.created_at)));
  row.appendChild(el("p","",m.body||"Message unavailable"));
  if(report.details)row.appendChild(el("p","",report.details));
  row.appendChild(el("p","gd-muted","Report ID: "+report.id+" · Status: "+report.status));
  var actions=el("div","gd-mod-actions");
  [["reviewing","Mark reviewing"],["resolved","Resolve"],["dismissed","Dismiss"]].forEach(function(choice){
   var b=el("button",choice[0]==="dismissed"?"secondary":"",choice[1]);b.type="button";
   b.addEventListener("click",async function(){b.disabled=true;var result=await db.rpc("review_global_discussion_report",{target_report:report.id,next_status:choice[0]});if(result.error){status("Could not update report: "+result.error.message);b.disabled=false;return;}status("Report status updated.");await loadReports();await loadAudit();});
   actions.appendChild(b);
  });
  if(m.id){
   var hide=el("button","secondary","Hide reported post");hide.type="button";
   hide.addEventListener("click",async function(){hide.disabled=true;var result=await db.rpc("moderate_global_discussion_message",{target_message:m.id,next_status:"hidden",moderation_note:"Actioned from member report "+report.id});if(result.error){status("Could not hide post: "+result.error.message);hide.disabled=false;return;}await db.rpc("review_global_discussion_report",{target_report:report.id,next_status:"resolved"});status("Reported post hidden and report resolved.");await loadFeed(true);await loadReports();await loadAudit();});
   actions.appendChild(hide);
  }
  row.appendChild(actions);reportQueue.appendChild(row);
 });
}
function subscribeRoom(){
 if(channel){db.removeChannel(channel);channel=null;}
 if(!activeRoom)return;
 channel=db.channel("global-discussion-room-"+activeRoom.id)
  .on("postgres_changes",{event:"*",schema:"public",table:"global_discussion_messages",filter:"room_id=eq."+activeRoom.id},function(){loadFeed(true);})
  .subscribe(function(state){if(state==="SUBSCRIBED")setConnection("Live","New posts appear automatically");else if(state==="CHANNEL_ERROR"||state==="TIMED_OUT")setConnection("Reconnecting","Refreshing the room feed");});
}
async function selectRoom(room){
 activeRoom=room;document.getElementById("gd-room-title").textContent=room.title;document.getElementById("gd-room-description").textContent=room.description||"Open discussion";
 renderRooms();subscribeRoom();await loadFeed(true);
}
async function loadRooms(){
 var r=await db.from("global_discussion_rooms").select("id,slug,title,description,sort_order").eq("is_active",true).order("sort_order",{ascending:true});
 if(r.error){roomList.replaceChildren(el("p","gd-muted","Discussion rooms are not available yet. Confirm the Global Discussion migration has been installed."));status("The discussion service is waiting for its isolated database migration.");setConnection("Unavailable","The discussion schema is not installed");return;}
 rooms=r.data||[];
 if(!rooms.length){roomList.replaceChildren(el("p","gd-muted","No active rooms are available."));return;}
 activeRoom=rooms.find(function(x){return x.slug==="world-desk";})||rooms[0];renderRooms();await selectRoom(activeRoom);
}
async function init(){
 if(!db){setConnection("Unavailable","Account service could not initialise");status("IronTeal account services are not configured.");return;}
 var sessionResult=await db.auth.getSession();user=sessionResult.data&&sessionResult.data.session&&sessionResult.data.session.user;
 if(user){
  document.getElementById("gd-account-link").href="account.html";document.getElementById("gd-account-link").textContent="My account";document.getElementById("gd-profile-link").hidden=false;
  var profile=await db.from("profiles").select("role").eq("id",user.id).maybeSingle();isAdmin=!!(profile.data&&profile.data.role==="admin");
  var access=await db.rpc("has_reading_access");canPost=!access.error&&!!access.data;
  if(canPost)composeWrap.hidden=false;else status("Your account can read the public discussion, but posting is limited to approved IronTeal member accounts.");
  var blocks=await db.from("global_discussion_blocks").select("blocked_id");if(!blocks.error)(blocks.data||[]).forEach(function(x){blockedIds[x.blocked_id]=true;});
  if(isAdmin){moderation.hidden=false;await loadReports();await loadAudit();}
  setConnection("Connected","Signed in as an IronTeal member");
 }else{
  signinPrompt.hidden=false;setConnection("Public feed","Sign in to publish and interact");
 }
 form.addEventListener("submit",async function(e){
  e.preventDefault();if(!user||!canPost){status("Sign in with an approved IronTeal account to post.");return;}
  var body=messageInput.value.trim();if(!body)return;if(body.length>2000){status("Posts must be 2,000 characters or fewer.");return;}
  sendButton.disabled=true;var r=await db.from("global_discussion_messages").insert({room_id:activeRoom.id,author_id:user.id,body:body});
  if(r.error){status("Post not sent: "+r.error.message);sendButton.disabled=false;return;}
  messageInput.value="";document.getElementById("gd-char-count").textContent="0";sendButton.disabled=false;status("Your post is live in "+activeRoom.title+".");await loadFeed(true);
 });
 messageInput.addEventListener("input",function(){document.getElementById("gd-char-count").textContent=String(messageInput.value.length);});
 loadMore.addEventListener("click",function(){loadFeed(false);});
 await loadRooms();
}
document.addEventListener("DOMContentLoaded",function(){init().catch(function(error){setConnection("Unavailable","Please refresh the page");status("Global Discussion could not start: "+(error&&error.message||"Unknown error"));});});
})();
