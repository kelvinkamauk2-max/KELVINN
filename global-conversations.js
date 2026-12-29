(function(){
"use strict";
var db=window.RMS&&RMS.init(),user=null,profile=null,rooms=[],activeRoom=null,channel=null,profiles={};
var roomList=document.getElementById("global-room-list"),messageList=document.getElementById("global-message-list");
var statusEl=document.getElementById("global-chat-status"),accessEl=document.getElementById("global-chat-access");
var form=document.getElementById("global-message-form"),input=document.getElementById("global-message-input");
var roomName=document.getElementById("global-room-name"),roomKind=document.getElementById("global-room-kind");
var roomDescription=document.getElementById("global-room-description"),roomContext=document.getElementById("global-room-context");
var moderationLink=document.getElementById("global-moderation-link"),sendButton=form&&form.querySelector("button[type=submit]");
var selectedRoomSlug="world",loading=false,pendingGlobeSelection=null;

function el(tag,className,text){var node=document.createElement(tag);if(className)node.className=className;if(text!==undefined&&text!==null)node.textContent=text;return node;}
function setStatus(message){if(statusEl)statusEl.textContent=message||"";}
function showAccess(message,linkText,href){
 accessEl.hidden=false;accessEl.replaceChildren();accessEl.append(el("p","",message));
 if(linkText&&href){var a=el("a","",linkText);a.href=href;accessEl.append(a);}
 form.hidden=true;
}
function migrationUnavailable(){
 setStatus("Conversations are not active yet");
 messageList.replaceChildren(el("p","global-empty","The global conversation service is waiting for its database migration. No demo or simulated messages are shown."));
 roomList.replaceChildren(el("p","global-loading","Rooms will appear when the service is enabled."));
 showAccess("The Living Globe newsroom remains available. Member conversations will appear here after the separate database migration is approved and installed.");
}
function safeTime(value){if(!value)return "";var date=new Date(value);if(Number.isNaN(date.getTime()))return "";return new Intl.DateTimeFormat(undefined,{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}).format(date);}
function memberName(p){return p&&(p.full_name||p.username)||"IronTeal member";}
function roleLabel(role){return ({admin:"Admin",editor:"Editor",journalist:"Journalist",reader:"Member"})[role]||"Member";}
function clearChannel(){if(channel&&db){db.removeChannel(channel);channel=null;}}
function isMissingTable(error){var text=(error&&((error.message||"")+" "+(error.code||""))||"").toLowerCase();return text.includes("global_conversation")&&(text.includes("does not exist")||text.includes("schema cache")||text.includes("could not find"));}
function regionForLocation(location){
 if(!location)return "world";
 var label=String(location.label||"").toLowerCase(),lat=Number(location.lat),lng=Number(location.lng);
 if(label.includes("kenya"))return "kenya";
 if(Number.isFinite(lat)&&Number.isFinite(lng)){
  if(lng < -30)return "americas";
  if(lat>=12&&lat<=42&&lng>=26&&lng<=65)return "middle-east";
  if(lat>=35&&lat<=72&&lng>=-12&&lng<45)return "europe";
  if(lat>=-35&&lat<37&&lng>=-18&&lng<52)return "africa";
  if(lng>=110&&lat< -10)return "oceania";
  if(lng>=45&&lng<=180)return "asia";
 }
 return "world";
}
function renderRooms(){
 roomList.replaceChildren();
 rooms.forEach(function(room){
  var button=el("button","global-room-button");button.type="button";
  button.setAttribute("aria-pressed",String(activeRoom&&room.id===activeRoom.id));
  var name=el("span","",room.name),kind=el("small","",room.room_type==="region"?"Region":room.room_type==="topic"?"Topic":"Global");
  button.append(name,kind);button.addEventListener("click",function(){selectRoom(room.slug,"");});roomList.append(button);
 });
}
async function loadProfiles(ids){
 var missing=Array.from(new Set(ids)).filter(function(id){return id&&!profiles[id];});
 if(!missing.length)return;
 var result=await db.from("profiles").select("id,full_name,username,avatar_url,role").in("id",missing);
 if(!result.error)(result.data||[]).forEach(function(p){profiles[p.id]=p;});
}
function reportForm(message){
 var details=el("details","global-report"),summary=el("summary","", "Report");
 var formNode=document.createElement("form"),reason=document.createElement("select"),extra=document.createElement("textarea"),submit=el("button","","Send report");
 reason.setAttribute("aria-label","Report reason");
 [["spam","Spam"],["harassment","Harassment"],["hate_or_discrimination","Hate or discrimination"],["threats","Threats or intimidation"],["privacy","Private or identifying information"],["misleading_content","Potentially misleading content"],["other","Other"]].forEach(function(item){var option=el("option","",item[1]);option.value=item[0];reason.append(option);});
 extra.maxLength=1000;extra.placeholder="Optional context for the moderators";extra.setAttribute("aria-label","Additional report details");
 submit.type="submit";formNode.append(reason,extra,submit);
 formNode.addEventListener("submit",async function(event){
  event.preventDefault();submit.disabled=true;
  var result=await db.from("global_conversation_reports").insert({message_id:message.id,reporter_id:user.id,reason:reason.value,details:extra.value.trim()});
  if(result.error){setStatus(result.error.code==="23505"?"You have already reported this message.":"Report could not be sent: "+result.error.message);submit.disabled=false;return;}
  details.replaceChildren(el("span","global-message-time","Report sent to IronTeal moderators."));setStatus("Thank you. Your report has been submitted for review.");
 });
 details.append(summary,formNode);return details;
}
async function blockMember(message){
 var person=profiles[message.author_id];if(!person)return;
 if(!window.confirm("Block "+memberName(person)+"? Their public messages will be hidden from your view and private messaging remains governed by your existing block settings."))return;
 var result=await db.from("member_blocks").insert({blocker_id:user.id,blocked_id:message.author_id});
 if(result.error&&result.error.code!=="23505"){setStatus("Could not block this member: "+result.error.message);return;}
 setStatus("Member blocked. Their messages are hidden from your view.");
 await loadMessages();
}
function renderMessages(rows){
 messageList.replaceChildren();
 if(!rows.length){messageList.append(el("p","global-empty","No messages in this room yet. Start the first conversation."));return;}
 rows.forEach(function(message){
  var own=message.author_id===user.id,person=profiles[message.author_id]||{};
  var card=el("article","global-message-card"+(own?" mine":""));
  var head=el("div","global-message-head"),name=el("span","",memberName(person)),role=el("span","global-member-role",roleLabel(person.role));
  head.append(name,role);
  var body=el("p","global-message-body",message.body);
  var time=el("time","global-message-time",safeTime(message.created_at)+(message.edited_at?" · Edited":""));
  card.append(head,body,time);
  if(!own){
   var actions=el("div","global-message-actions");
   var block=el("button","","Block member");block.type="button";block.addEventListener("click",function(){blockMember(message);});
   actions.append(block,reportForm(message));card.append(actions);
  }
  messageList.append(card);
 });
 messageList.scrollTop=messageList.scrollHeight;
}
async function loadMessages(){
 if(!activeRoom||!user)return;
 var result=await db.from("global_conversation_messages")
  .select("id,room_id,author_id,body,created_at,edited_at,status")
  .eq("room_id",activeRoom.id).eq("status","visible")
  .order("created_at",{ascending:true}).limit(100);
 if(result.error){if(isMissingTable(result.error)){migrationUnavailable();return;}setStatus("Messages could not load: "+result.error.message);return;}
 var rows=result.data||[];await loadProfiles(rows.map(function(m){return m.author_id;}));renderMessages(rows);
}
function subscribeRoom(){
 clearChannel();if(!activeRoom)return;
 channel=db.channel("it-global-conversations-"+activeRoom.id)
  .on("postgres_changes",{event:"*",schema:"public",table:"global_conversation_messages",filter:"room_id=eq."+activeRoom.id},function(){loadMessages();})
  .subscribe(function(state){
   if(state==="SUBSCRIBED")setStatus("Live · connected to "+activeRoom.name);
   else if(state==="CHANNEL_ERROR"||state==="TIMED_OUT")setStatus("Reconnecting to the conversation…");
  });
}
async function selectRoom(slug,context){
 var room=rooms.find(function(item){return item.slug===slug;})||rooms.find(function(item){return item.slug==="world";});
 if(!room)return;
 var changed=!activeRoom||activeRoom.id!==room.id;activeRoom=room;selectedRoomSlug=room.slug;
 roomName.textContent=room.name;roomKind.textContent=room.room_type==="region"?"REGIONAL ROOM":room.room_type==="topic"?"TOPIC ROOM":"GLOBAL ROOM";
 roomDescription.textContent=room.description||"A member conversation on IronTeal.";
 if(context){roomContext.hidden=false;roomContext.textContent="Following the globe: "+context;}
 else{roomContext.hidden=true;roomContext.textContent="";}
 renderRooms();
 if(changed){messageList.replaceChildren(el("p","global-loading","Loading real member messages…"));await loadMessages();subscribeRoom();}
}
async function init(){
 if(!db){migrationUnavailable();return;}
 var session=await db.auth.getSession();user=session.data&&session.data.session&&session.data.session.user;
 if(!user){
  setStatus("Member sign-in required");
  showAccess("Sign in with an approved IronTeal account to read and join these conversations.","Sign in to IronTeal","login.html?next="+encodeURIComponent("living-globe.html#global-conversations"));
  roomList.replaceChildren(el("p","global-loading","Rooms are available to approved members."));
  messageList.replaceChildren(el("p","global-empty","Sign in to see real member conversations. No sample messages are displayed."));
  return;
 }
 var access=await db.rpc("has_reading_access");
 if(access.error){setStatus("Account access could not be verified");showAccess("We could not verify your member access. Please refresh or contact IronTeal support.");return;}
 if(!access.data){
  setStatus("Account approval required");
  showAccess("Your account does not yet have approved member access. Once approved, you can read and join the global conversations.","Check account status","pending.html");
  messageList.replaceChildren(el("p","global-empty","Conversations are available to approved IronTeal members."));
  return;
 }
 var p=await db.from("profiles").select("id,full_name,username,avatar_url,role").eq("id",user.id).maybeSingle();
 profile=p.data||{};profiles[user.id]=profile;
 if(profile.role==="admin"||profile.role==="editor")moderationLink.hidden=false;
 var roomResult=await db.from("global_conversation_rooms").select("id,slug,name,description,room_type,region_key,sort_order").eq("is_active",true).order("sort_order",{ascending:true});
 if(roomResult.error){if(isMissingTable(roomResult.error)){migrationUnavailable();return;}setStatus("Conversation rooms could not load: "+roomResult.error.message);showAccess("The conversation service is temporarily unavailable. The newsroom and globe remain available.");return;}
 rooms=roomResult.data||[];
 if(!rooms.length){migrationUnavailable();return;}
 form.hidden=false;accessEl.hidden=true;renderRooms();
 if(pendingGlobeSelection){var pending=pendingGlobeSelection;pendingGlobeSelection=null;await selectRoom(regionForLocation(pending.location),pending.headline||pending.location&&pending.location.label||"");}
 else await selectRoom("world","");
 setStatus("Connected · approved IronTeal member");
}
form.addEventListener("submit",async function(event){
 event.preventDefault();var body=input.value.trim();if(!body||!activeRoom||!user||loading)return;
 loading=true;sendButton.disabled=true;
 var result=await db.from("global_conversation_messages").insert({room_id:activeRoom.id,author_id:user.id,body:body});
 loading=false;sendButton.disabled=false;
 if(result.error){setStatus(result.error.message.includes("rate limit")?"You are posting quickly. Please wait a moment.":"Message not sent: "+result.error.message);return;}
 input.value="";setStatus("Message posted.");await loadMessages();
});
window.addEventListener("ironteal:globe-story-selected",function(event){
 var data=event.detail||{};pendingGlobeSelection=data;
 if(!rooms.length)return;
 pendingGlobeSelection=null;selectRoom(regionForLocation(data.location),data.headline||data.location&&data.location.label||"");
});
document.addEventListener("visibilitychange",function(){if(!document.hidden&&activeRoom)loadMessages();});
window.addEventListener("beforeunload",clearChannel);
init().catch(function(error){setStatus("Global conversations could not start: "+(error&&error.message||"Please refresh."));});
})();