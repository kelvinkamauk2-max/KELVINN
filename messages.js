(function(){
"use strict";
var db=window.RMS&&RMS.init(),user=null,activeConversation=null,activeMember=null,channel=null,profiles={},conversations=[];
var statusEl=document.getElementById("messages-status"),listEl=document.getElementById("conversation-list"),searchEl=document.getElementById("member-search"),resultsEl=document.getElementById("member-results"),chatEl=document.getElementById("chat-messages"),titleEl=document.getElementById("chat-title"),formEl=document.getElementById("message-form"),bodyEl=document.getElementById("message-body"),blockBtn=document.getElementById("block-member");
function status(s){statusEl.textContent=s||"";}
function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
function name(p){return p&&(p.full_name||p.username)||"IronTeal member";}
function counterpart(c){return c.member_one_id===user.id?c.member_two_id:c.member_one_id;}
function time(s){return s?new Date(s).toLocaleString(undefined,{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}):"";}
async function loadProfiles(ids){var missing=ids.filter(function(id){return id&&!profiles[id];});if(!missing.length)return;var r=await db.from("profiles").select("id,full_name,username,avatar_url,role").in("id",missing);if(!r.error)(r.data||[]).forEach(function(p){profiles[p.id]=p;});}
async function loadConversations(){
 var r=await db.from("member_conversations").select("id,member_one_id,member_two_id,last_message_at,updated_at").order("last_message_at",{ascending:false,nullsFirst:false}).limit(100);
 if(r.error){status("Your conversations could not load. Confirm Migration 30 is installed.");return;}
 conversations=r.data||[];await loadProfiles(conversations.map(counterpart));
 var ids=conversations.map(function(c){return c.id;}),latest={},unread={};
 if(ids.length){var m=await db.from("member_messages").select("conversation_id,sender_id,body,created_at,read_at").in("conversation_id",ids).order("created_at",{ascending:false}).limit(500);
  if(!m.error)(m.data||[]).forEach(function(x){if(!latest[x.conversation_id])latest[x.conversation_id]=x;if(x.sender_id!==user.id&&!x.read_at)unread[x.conversation_id]=(unread[x.conversation_id]||0)+1;});
 }
 listEl.replaceChildren();
 if(!conversations.length){listEl.appendChild(el("p","messages-empty","No conversations yet. Search for a member above to start one."));return;}
 conversations.forEach(function(c){var p=profiles[counterpart(c)]||{},b=el("button","conversation-item",null);b.type="button";b.setAttribute("aria-current",String(c.id===activeConversation));b.appendChild(el("strong","",name(p)));var last=latest[c.id];b.appendChild(el("small","",last?(last.sender_id===user.id?"You: ":"")+last.body: "Start the conversation"));if(unread[c.id])b.appendChild(el("small","",unread[c.id]+" unread"));b.addEventListener("click",function(){openConversation(c.id);});listEl.appendChild(b);});
}
async function openConversation(id){
 var c=conversations.find(function(x){return x.id===id;});if(!c)return;
 activeConversation=id;activeMember=counterpart(c);await loadProfiles([activeMember]);var p=profiles[activeMember]||{};
 titleEl.textContent=name(p);blockBtn.hidden=false;formEl.hidden=false;
 if(channel){db.removeChannel(channel);channel=null;}
 await renderMessages();
 channel=db.channel("it-private-chat-"+id).on("postgres_changes",{event:"INSERT",schema:"public",table:"member_messages",filter:"conversation_id=eq."+id},function(){renderMessages();loadConversations();}).subscribe();
 loadConversations();
}
async function renderMessages(){
 if(!activeConversation)return;
 var r=await db.from("member_messages").select("id,sender_id,body,created_at,read_at").eq("conversation_id",activeConversation).order("created_at",{ascending:true}).limit(300);
 if(r.error){status("Messages could not load. Check Migration 30 and your connection.");return;}
 chatEl.replaceChildren();
 if(!(r.data||[]).length)chatEl.appendChild(el("p","messages-empty","Say hello and start the conversation."));
 (r.data||[]).forEach(function(m){
  var bubble=el("article","message-bubble"+(m.sender_id===user.id?" mine":""));
  bubble.appendChild(el("div","",m.body));
  bubble.appendChild(el("time","message-meta",time(m.created_at)+(m.sender_id===user.id?(m.read_at?" · Read":" · Sent"):"")));
  var actions=el("div","message-actions");var report=el("button","","Report");report.type="button";report.addEventListener("click",async function(){if(!confirm("Report this message to the IronTeal moderation team?"))return;var q=await db.from("member_message_reports").insert({reporter_id:user.id,message_id:m.id,reason:"other",details:""});status(q.error?"Could not submit report.":"Message reported for review.");});actions.appendChild(report);bubble.appendChild(actions);chatEl.appendChild(bubble);
 });
 chatEl.scrollTop=chatEl.scrollHeight;
 var read=await db.from("member_messages").update({read_at:new Date().toISOString()}).eq("conversation_id",activeConversation).neq("sender_id",user.id).is("read_at",null);
 if(read.error)console.warn("Could not mark messages read",read.error.message);
}
searchEl.addEventListener("input",async function(){
 var q=searchEl.value.trim().toLowerCase();resultsEl.replaceChildren();if(q.length<2)return;
 var r=await db.from("profiles").select("id,full_name,username,role,account_status").in("role",["reader","journalist","editor","admin"]).limit(200);
 if(r.error){status("Member search is temporarily unavailable.");return;}
 (r.data||[]).filter(function(p){return p.id!==user.id&&((p.full_name||"").toLowerCase().includes(q)||(p.username||"").toLowerCase().includes(q))&&(p.role==="admin"||p.account_status==="approved");}).slice(0,8).forEach(function(p){
  var b=el("button","member-result",null);b.type="button";b.appendChild(el("span","",name(p)+(p.username?" · @"+p.username:"")));b.appendChild(el("strong","","Message"));b.addEventListener("click",async function(){b.disabled=true;status("Opening private conversation…");var created=await db.rpc("create_direct_conversation",{target_user:p.id});if(created.error){status(created.error.message||"Could not start conversation.");b.disabled=false;return;}profiles[p.id]=p;await loadConversations();await openConversation(created.data);searchEl.value="";resultsEl.replaceChildren();status("Private conversation ready.");});resultsEl.appendChild(b);
 });
 if(!resultsEl.children.length)resultsEl.appendChild(el("p","messages-empty","No matching active members found."));
});
formEl.addEventListener("submit",async function(e){
 e.preventDefault();var body=bodyEl.value.trim();if(!body||!activeConversation)return;
 var send=formEl.querySelector("button[type=submit]");send.disabled=true;
 var r=await db.from("member_messages").insert({conversation_id:activeConversation,sender_id:user.id,body:body});
 send.disabled=false;if(r.error){status("Message not sent: "+r.error.message);return;}
 bodyEl.value="";status("Message sent.");await renderMessages();await loadConversations();
});
blockBtn.addEventListener("click",async function(){
 if(!activeMember||!confirm("Block this member? They will not be able to start or send messages to you."))return;
 var r=await db.from("member_blocks").insert({blocker_id:user.id,blocked_id:activeMember});
 if(r.error){status("Could not block this member: "+r.error.message);return;}
 formEl.hidden=true;blockBtn.hidden=true;status("Member blocked. You can manage this block from your account settings in a later update.");
});
async function init(){
 if(!db){status("Messaging service is unavailable.");return;}
 var s=await db.auth.getSession();user=s.data&&s.data.session&&s.data.session.user;
 if(!user){location.replace("login.html?next=messages.html");return;}
 var access=await db.rpc("has_reading_access");
 if(access.error||!access.data){status("Messaging is available to approved IronTeal members. Check your account access.");formEl.hidden=true;return;}
 await loadConversations();status("Private messaging is ready. Messages are visible only to conversation participants.");
 document.getElementById("logout").addEventListener("click",function(e){e.preventDefault();RMS.logout();});
}
document.addEventListener("DOMContentLoaded",function(){init().catch(function(e){status("Messaging could not start: "+(e&&e.message||"Please refresh."));});});
})();