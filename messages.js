(function(){
"use strict";
var db=window.RMS&&RMS.init(),user=null,activeConversation=null,activeMember=null,channel=null,profiles={},conversations=[],preferences={},latestMessages={},unreadCounts={};
var conversationSearch=document.getElementById("conversation-search"),conversationFilter=document.getElementById("conversation-filter"),archiveBtn=document.getElementById("archive-conversation"),muteBtn=document.getElementById("mute-conversation");
var mediaEl=document.getElementById("media-tools"),recordBtn=document.getElementById("record-voice"),recordStatus=document.getElementById("record-status"),recorder=null,recordStream=null,recordChunks=[],recordTimer=null,recordStarted=0,fileEl=document.getElementById("message-attachment"),fileNameEl=document.getElementById("attachment-name"),emojiEl=document.getElementById("emoji-tools"),gifEl=document.getElementById("gif-tools"),statusEl=document.getElementById("messages-status"),listEl=document.getElementById("conversation-list"),searchEl=document.getElementById("member-search"),resultsEl=document.getElementById("member-results"),chatEl=document.getElementById("chat-messages"),titleEl=document.getElementById("chat-title"),formEl=document.getElementById("message-form"),bodyEl=document.getElementById("message-body"),blockBtn=document.getElementById("block-member");
function status(s){statusEl.textContent=s||"";}
function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
function name(p){return p&&(p.full_name||p.username)||"IronTeal member";}
function counterpart(c){return c.member_one_id===user.id?c.member_two_id:c.member_one_id;}
function time(s){return s?new Date(s).toLocaleString(undefined,{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}):"";}
function safeGifUrl(value){
 try{
  var u=new URL(value.trim());
  var host=u.hostname.toLowerCase();
  var allowed=["media.giphy.com","i.giphy.com","media.tenor.com","c.tenor.com"];
  if(u.protocol!=="https:"||u.username||u.password||allowed.indexOf(host)<0||!/\.gif$/i.test(u.pathname))return null;
  return u.href;
 }catch(_){return null;}
}
async function loadProfiles(ids){var missing=ids.filter(function(id){return id&&!profiles[id];});if(!missing.length)return;var r=await db.from("profiles").select("id,full_name,username,avatar_url,role").in("id",missing);if(!r.error)(r.data||[]).forEach(function(p){profiles[p.id]=p;});}
async function loadConversations(){
 var r=await db.from("member_conversations").select("id,member_one_id,member_two_id,last_message_at,updated_at").order("last_message_at",{ascending:false,nullsFirst:false}).limit(500);
 if(r.error){status("Your conversations could not load. Confirm Migration 30 is installed.");return;}
 conversations=r.data||[];await loadProfiles(conversations.map(counterpart));
 var ids=conversations.map(function(c){return c.id;}),latest={},unread={};
 preferences={};latestMessages={};unreadCounts={};
 if(ids.length){var pref=await db.from("member_conversation_preferences").select("conversation_id,archived_at,is_muted").in("conversation_id",ids);if(!pref.error)(pref.data||[]).forEach(function(x){preferences[x.conversation_id]=x;});}
 if(ids.length){var m=await db.from("member_messages").select("conversation_id,sender_id,body,created_at,read_at,edited_at,deleted_at").in("conversation_id",ids).order("created_at",{ascending:false}).limit(500);
  if(!m.error)(m.data||[]).forEach(function(x){if(!latest[x.conversation_id])latest[x.conversation_id]=x;if(x.sender_id!==user.id&&!x.read_at)unread[x.conversation_id]=(unread[x.conversation_id]||0)+1;});
 }
 latestMessages=latest;unreadCounts=unread;
 renderConversationList();
}
function conversationBucket(c){
 var stamp=c.last_message_at||latestMessages[c.id]&&latestMessages[c.id].created_at||c.updated_at;
 var d=new Date(stamp||Date.now());if(isNaN(d.getTime()))return "Earlier";
 var today=new Date();today.setHours(0,0,0,0);var day=new Date(d);day.setHours(0,0,0,0);var diff=Math.floor((today-day)/86400000);
 if(diff<=0)return "Today";if(diff===1)return "Yesterday";if(diff<7)return "Previous 7 days";return "Earlier";
}
function renderConversationList(){
 listEl.replaceChildren();
 if(!conversations.length){listEl.appendChild(el("p","messages-empty","No conversations yet. Search for a member above to start one."));return;}
 var q=(conversationSearch.value||"").trim().toLowerCase(),mode=conversationFilter.value;
 var rows=conversations.filter(function(c){var pref=preferences[c.id]||{},p=profiles[counterpart(c)]||{},last=latestMessages[c.id],text=[name(p),p.username||"",last&&last.body||""].join(" ").toLowerCase();var archived=!!pref.archived_at,unread=!!unreadCounts[c.id];if(mode==="archived"&&!archived)return false;if(mode==="unread"&&(archived||!unread))return false;if(mode!=="archived"&&archived)return false;return !q||text.includes(q);});
 if(!rows.length){listEl.appendChild(el("p","messages-empty",mode==="unread"?"No unread conversations.":mode==="archived"?"No archived conversations.":"No conversations match your search."));return;}
 rows.sort(function(a,b){return new Date(b.last_message_at||b.updated_at||0)-new Date(a.last_message_at||a.updated_at||0);});
 var order=["Today","Yesterday","Previous 7 days","Earlier"],lastGroup="";
 rows.forEach(function(c){
  var group=conversationBucket(c);if(mode==="history"&&group!==lastGroup){listEl.appendChild(el("div","conversation-group-title",group));lastGroup=group;}
  var p=profiles[counterpart(c)]||{},b=el("button","conversation-item",null);b.type="button";b.setAttribute("aria-current",String(c.id===activeConversation));
  b.appendChild(el("strong","",name(p)));var last=latestMessages[c.id];
  b.appendChild(el("small","conversation-preview",last?(last.deleted_at?"Message deleted":(last.sender_id===user.id?"You: ":"")+last.body):"No messages yet"));
  var stamp=last&&last.created_at||c.last_message_at||c.updated_at;b.appendChild(el("small","conversation-time",time(stamp)));
  var flags=[];if(unreadCounts[c.id])flags.push(unreadCounts[c.id]+" unread");if((preferences[c.id]||{}).is_muted)flags.push("Muted");if((preferences[c.id]||{}).archived_at)flags.push("Archived");if(flags.length)b.appendChild(el("small","conversation-flags",flags.join(" · ")));
  b.addEventListener("click",function(){openConversation(c.id);});listEl.appendChild(b);
 });
}
async function saveConversationPreference(patch){if(!activeConversation)return;var current=preferences[activeConversation]||{};var row={conversation_id:activeConversation,user_id:user.id,archived_at:current.archived_at||null,is_muted:!!current.is_muted};Object.keys(patch).forEach(function(k){row[k]=patch[k];});var r=await db.from("member_conversation_preferences").upsert(row,{onConflict:"user_id,conversation_id"});if(r.error){status("Could not update conversation settings. Confirm Migration 34 is installed.");return;}preferences[activeConversation]=row;updateConversationButtons();renderConversationList();status("Conversation settings updated.");}
function updateConversationButtons(){var pref=preferences[activeConversation]||{};archiveBtn.hidden=!activeConversation;muteBtn.hidden=!activeConversation;archiveBtn.textContent=pref.archived_at?"Unarchive":"Archive";muteBtn.textContent=pref.is_muted?"Unmute":"Mute";}
async function openConversation(id){
 var c=conversations.find(function(x){return x.id===id;});if(!c)return;
 activeConversation=id;activeMember=counterpart(c);await loadProfiles([activeMember]);var p=profiles[activeMember]||{};
 titleEl.textContent=name(p);blockBtn.hidden=false;updateConversationButtons();formEl.hidden=false;mediaEl.hidden=false;emojiEl.hidden=false;gifEl.hidden=false;recordBtn.hidden=false;
 if(channel){db.removeChannel(channel);channel=null;}
 await renderMessages();
 channel=db.channel("it-private-chat-"+id)
  .on("postgres_changes",{event:"*",schema:"public",table:"member_messages",filter:"conversation_id=eq."+id},function(){renderMessages();loadConversations();})
  .on("postgres_changes",{event:"*",schema:"public",table:"member_message_reactions"},function(){renderMessages();}).subscribe();
 loadConversations();
}
async function toggleReaction(messageId,emoji){
 var existing=await db.from("member_message_reactions").select("id").eq("message_id",messageId).eq("user_id",user.id).eq("emoji",emoji).maybeSingle();
 if(existing.error){status("Reactions are not ready. Run Migration 31.");return;}
 var result=existing.data?await db.from("member_message_reactions").delete().eq("id",existing.data.id):await db.from("member_message_reactions").insert({message_id:messageId,user_id:user.id,emoji:emoji});
 if(result.error){status("Could not save reaction: "+result.error.message);return;}
 await renderMessages();
}
async function renderMessages(){
 if(!activeConversation)return;
 var r=await db.from("member_messages").select("id,sender_id,body,created_at,read_at,edited_at,deleted_at").eq("conversation_id",activeConversation).order("created_at",{ascending:true}).limit(300);
 if(r.error){status("Messages could not load. Check Migration 30 and your connection.");return;}
 var messageRows=r.data||[],reactionMap={};
 if(messageRows.length){
  var rr=await db.from("member_message_reactions").select("id,message_id,user_id,emoji").in("message_id",messageRows.map(function(x){return x.id;}));
  if(!rr.error)(rr.data||[]).forEach(function(x){(reactionMap[x.message_id]||(reactionMap[x.message_id]=[])).push(x);});
 }
 chatEl.replaceChildren();
 if(!messageRows.length)chatEl.appendChild(el("p","messages-empty","Say hello and start the conversation."));
 for(var i=0;i<messageRows.length;i++){
  var m=messageRows[i],bubble=el("article","message-bubble"+(m.sender_id===user.id?" mine":""));
  var mediaMatch=/^\[\[it-media:([^\]]+)\]\](?:\n([\s\S]*))?$/.exec(m.body||"");
  if(m.deleted_at){bubble.appendChild(el("div","message-deleted","This message was deleted."));}
  else if(mediaMatch){
   var signed=await db.storage.from("member-message-media").createSignedUrl(mediaMatch[1],3600);
   if(signed.error||!signed.data||!signed.data.signedUrl){
    bubble.appendChild(el("p","gif-note","Attachment unavailable or access expired."));
   }else if(/\.(webm|ogg|m4a|mp3|wav)$/i.test(mediaMatch[1])){
    var audio=document.createElement("audio");audio.className="message-audio";audio.src=signed.data.signedUrl;audio.controls=true;audio.preload="metadata";bubble.appendChild(audio);
   }else if(/\.(mp4|webm)$/i.test(mediaMatch[1])){
    var video=document.createElement("video");video.className="message-attachment";video.src=signed.data.signedUrl;video.controls=true;video.preload="metadata";video.playsInline=true;bubble.appendChild(video);
   }else{
    var photo=document.createElement("img");photo.className="message-attachment";photo.src=signed.data.signedUrl;photo.alt="Private image attachment";photo.loading="lazy";photo.referrerPolicy="no-referrer";bubble.appendChild(photo);
   }
   if(mediaMatch[2])bubble.appendChild(el("div","media-caption",mediaMatch[2]));
  }else{
   var gif=safeGifUrl(m.body);
   if(gif){
    var image=document.createElement("img");image.className="message-gif";image.src=gif;image.alt="Shared GIF";image.loading="lazy";image.referrerPolicy="no-referrer";
    image.addEventListener("error",function(){image.replaceWith(el("p","gif-note","This GIF could not be loaded. Open the source link below."));});
    bubble.appendChild(image);
    var source=document.createElement("a");source.href=gif;source.target="_blank";source.rel="noopener noreferrer nofollow";source.textContent="Open GIF";source.className="gif-note";bubble.appendChild(source);
   }else{bubble.appendChild(el("div","",m.body));}
  }
  bubble.appendChild(el("time","message-meta",time(m.created_at)+(m.edited_at?" · Edited":"")+(m.sender_id===user.id?(m.read_at?" · Read":" · Sent"):"")));
  var reactions=reactionMap[m.id]||[];
  if(reactions.length&&!m.deleted_at){
   var group=el("div","reaction-list"),counts={};
   reactions.forEach(function(x){counts[x.emoji]=(counts[x.emoji]||0)+1;});
   Object.keys(counts).forEach(function(emoji){
    var mine=reactions.some(function(x){return x.user_id===user.id&&x.emoji===emoji;});
    var chip=el("button","reaction-chip",emoji+" "+counts[emoji]);chip.type="button";chip.setAttribute("aria-pressed",String(mine));chip.setAttribute("aria-label",emoji+" reaction, "+counts[emoji]+" total");chip.addEventListener("click",function(){toggleReaction(m.id,emoji);});group.appendChild(chip);
   });
   bubble.appendChild(group);
  }
  var actions=el("div","message-actions");
  if(!m.deleted_at){
   ["👍","❤️","😂","😮","😢","🎉","👏","🙏","🔥","💡"].forEach(function(emoji){var react=el("button","",emoji);react.type="button";react.setAttribute("aria-label","React with "+emoji);react.addEventListener("click",(function(id){return function(){toggleReaction(id,emoji);};})(m.id));actions.appendChild(react);});
   if(m.sender_id===user.id){
    if(!mediaMatch){var edit=el("button","","Edit");edit.type="button";edit.addEventListener("click",(function(row){return async function(){var next=prompt("Edit your message:",row.body||"");if(next===null)return;next=next.trim();if(!next){status("A message cannot be empty.");return;}if(next.length>4000){status("Messages must be 4,000 characters or fewer.");return;}var saved=await db.from("member_messages").update({body:next,edited_at:new Date().toISOString()}).eq("id",row.id).eq("sender_id",user.id).is("deleted_at",null);if(saved.error){status("Message could not be edited: "+saved.error.message);return;}status("Message updated.");await renderMessages();await loadConversations();};})(m));actions.appendChild(edit);}
    var remove=el("button","","Delete");remove.type="button";remove.addEventListener("click",(function(row){return async function(){if(!confirm("Delete this message for everyone in the conversation?"))return;var gone=await db.from("member_messages").update({body:"This message was deleted.",deleted_at:new Date().toISOString()}).eq("id",row.id).eq("sender_id",user.id).is("deleted_at",null);if(gone.error){status("Message could not be deleted: "+gone.error.message);return;}var attachment=/^\\[\\[it-media:([^\\]]+)\\]\\]/.exec(row.body||"");var cleanup=attachment?await db.storage.from("member-message-media").remove([attachment[1]]):null;status(cleanup&&cleanup.error?"Message deleted, but its private attachment could not be removed.":"Message deleted.");await renderMessages();await loadConversations();};})(m));actions.appendChild(remove);
   }
  }
  var report=el("button","","Report");report.type="button";report.addEventListener("click",(function(id){return async function(){if(!confirm("Report this message to the IronTeal moderation team?"))return;var q=await db.from("member_message_reports").insert({reporter_id:user.id,message_id:id,reason:"other",details:""});status(q.error?"Could not submit report.":"Message reported for review.");};})(m.id));actions.appendChild(report);bubble.appendChild(actions);chatEl.appendChild(bubble);
 }
 chatEl.scrollTop=chatEl.scrollHeight;
 var read=await db.from("member_messages").update({read_at:new Date().toISOString()}).eq("conversation_id",activeConversation).neq("sender_id",user.id).is("read_at",null);
 if(read.error)console.warn("Could not mark messages read",read.error.message);
 await db.from("member_notifications").update({read_at:new Date().toISOString()}).eq("recipient_id",user.id).eq("kind","new_message").eq("conversation_id",activeConversation).is("read_at",null);
 await loadConversations();
}

async function uploadVoiceNote(blob,mime){
 if(!activeConversation||!user)return;
 if(blob.size>10*1024*1024){status("Voice notes must be 10 MB or smaller. Try a shorter recording.");return;}
 var ext=mime.indexOf("ogg")>=0?"ogg":mime.indexOf("mp4")>=0?"m4a":"webm";
 var path=activeConversation+"/"+user.id+"/"+crypto.randomUUID()+"."+ext;
 status("Uploading your voice note…");
 var up=await db.storage.from("member-message-media").upload(path,blob,{contentType:mime,cacheControl:"3600",upsert:false});
 if(up.error){status("Voice note upload failed: "+up.error.message+". Confirm Migration 33 is installed.");return;}
 var sent=await db.from("member_messages").insert({conversation_id:activeConversation,sender_id:user.id,body:"[[it-media:"+path+"]]" });
 if(sent.error){await db.storage.from("member-message-media").remove([path]);status("Voice note could not be sent: "+sent.error.message);return;}
 status("Voice note sent.");await renderMessages();await loadConversations();
}
async function startVoiceRecording(){
 if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||!window.MediaRecorder){status("Voice recording is not supported by this browser. Try a current version of Chrome or Edge over HTTPS.");return;}
 try{
  recordStream=await navigator.mediaDevices.getUserMedia({audio:true});
  var types=["audio/webm;codecs=opus","audio/ogg;codecs=opus","audio/mp4"];
  var chosen=types.find(function(t){return MediaRecorder.isTypeSupported(t);});
  recorder=chosen?new MediaRecorder(recordStream,{mimeType:chosen}):new MediaRecorder(recordStream);
  recordChunks=[];recordStarted=Date.now();
  recorder.ondataavailable=function(e){if(e.data&&e.data.size)recordChunks.push(e.data);};
  recorder.onstop=async function(){
   clearInterval(recordTimer);recordTimer=null;
   var mime=recorder.mimeType||"audio/webm",blob=new Blob(recordChunks,{type:mime});
   if(recordStream)recordStream.getTracks().forEach(function(t){t.stop();});recordStream=null;
   recordBtn.textContent="🎙 Record voice note";recordBtn.setAttribute("aria-pressed","false");recordBtn.disabled=false;recordStatus.textContent="";
   if(blob.size)try{await uploadVoiceNote(blob,mime);}catch(e){status("Could not send voice note: "+(e.message||"Please try again."));}
  };
  recorder.start(500);recordBtn.textContent="■ Stop and send";recordBtn.setAttribute("aria-pressed","true");
  recordStatus.textContent="Recording · 0:00 / 2:00";
  recordTimer=setInterval(function(){var seconds=Math.floor((Date.now()-recordStarted)/1000);recordStatus.textContent="Recording · "+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0")+" / 2:00";if(seconds>=120&&recorder&&recorder.state==="recording")recorder.stop();},500);
 }catch(e){if(recordStream)recordStream.getTracks().forEach(function(t){t.stop();});recordStream=null;status(e&&e.name==="NotAllowedError"?"Microphone permission was denied. Allow microphone access in your browser and try again.":"Could not access the microphone: "+(e.message||"Please try again."));}
}
recordBtn.addEventListener("click",function(){
 if(recorder&&recorder.state==="recording"){recordBtn.disabled=true;recorder.stop();return;}
 startVoiceRecording();
});

searchEl.addEventListener("input",async function(){
 var q=searchEl.value.trim().toLowerCase();resultsEl.replaceChildren();if(q.length<2)return;
 var r=await db.from("profiles").select("id,full_name,username,role").in("role",["reader","journalist","editor","admin"]).limit(200);
 if(r.error){status("Member search is temporarily unavailable.");return;}
 (r.data||[]).filter(function(p){return p.id!==user.id&&((p.full_name||"").toLowerCase().includes(q)||(p.username||"").toLowerCase().includes(q));}).slice(0,8).forEach(function(p){
  var b=el("button","member-result",null);b.type="button";b.appendChild(el("span","",name(p)+(p.username?" · @"+p.username:"")));b.appendChild(el("strong","","Message"));b.addEventListener("click",async function(){b.disabled=true;status("Opening private conversation…");var created=await db.rpc("create_direct_conversation",{target_user:p.id});if(created.error){status(created.error.message||"Could not start conversation.");b.disabled=false;return;}profiles[p.id]=p;await loadConversations();await openConversation(created.data);searchEl.value="";resultsEl.replaceChildren();status("Private conversation ready.");});resultsEl.appendChild(b);
 });
 if(!resultsEl.children.length)resultsEl.appendChild(el("p","messages-empty","No matching active members found."));
});
["😀","👍","❤️","😂","😮","🙏","🎉","🔥","💡","👏"].forEach(function(emoji){var b=el("button","",emoji);b.type="button";b.setAttribute("aria-label","Insert "+emoji);b.addEventListener("click",function(){var start=bodyEl.selectionStart||bodyEl.value.length,end=bodyEl.selectionEnd||bodyEl.value.length;bodyEl.value=bodyEl.value.slice(0,start)+emoji+bodyEl.value.slice(end);bodyEl.focus();bodyEl.setSelectionRange(start+emoji.length,start+emoji.length);});emojiEl.appendChild(b);});
fileEl.addEventListener("change",function(){fileNameEl.textContent=fileEl.files&&fileEl.files[0]?fileEl.files[0].name:"Images up to 15 MB · Videos up to 50 MB";});
formEl.addEventListener("submit",async function(e){
 e.preventDefault();var body=bodyEl.value.trim(),file=fileEl.files&&fileEl.files[0];if((!body&&!file)||!activeConversation)return;
 var send=formEl.querySelector("button[type=submit]");send.disabled=true;
 if(file){
  var imageTypes=["image/jpeg","image/png","image/webp","image/gif"],videoTypes=["video/mp4","video/webm"];
  var isImage=imageTypes.indexOf(file.type)>=0,isVideo=videoTypes.indexOf(file.type)>=0;
  if(!isImage&&!isVideo){status("Choose a JPG, PNG, WebP, GIF, MP4 or WebM file.");send.disabled=false;return;}
  if(file.size>(isImage?15:50)*1024*1024){status(isImage?"Images must be 15 MB or smaller.":"Videos must be 50 MB or smaller.");send.disabled=false;return;}
  var ext=(file.name.split(".").pop()||"").toLowerCase();if(!/^(jpg|jpeg|png|webp|gif|mp4|webm)$/.test(ext)){status("The file extension is not supported.");send.disabled=false;return;}
  var path=activeConversation+"/"+user.id+"/"+crypto.randomUUID()+"."+ext;
  var up=await db.storage.from("member-message-media").upload(path,file,{contentType:file.type,cacheControl:"3600",upsert:false});
  if(up.error){status("Upload failed: "+up.error.message+". Confirm Migration 32 is installed.");send.disabled=false;return;}
  var mediaBody="[[it-media:"+path+"]]"+(body?"\n"+body:"");
  var mr=await db.from("member_messages").insert({conversation_id:activeConversation,sender_id:user.id,body:mediaBody});
  if(mr.error){await db.storage.from("member-message-media").remove([path]);status("Attachment message could not be sent: "+mr.error.message);send.disabled=false;return;}
 }else{
  var r=await db.from("member_messages").insert({conversation_id:activeConversation,sender_id:user.id,body:body});
  if(r.error){status("Message not sent: "+r.error.message);send.disabled=false;return;}
 }
 send.disabled=false;bodyEl.value="";fileEl.value="";fileNameEl.textContent="Images up to 15 MB · Videos up to 50 MB";status("Message sent.");await renderMessages();await loadConversations();
});
conversationSearch.addEventListener("input",renderConversationList);conversationFilter.addEventListener("change",renderConversationList);
archiveBtn.addEventListener("click",function(){var p=preferences[activeConversation]||{};saveConversationPreference({archived_at:p.archived_at?null:new Date().toISOString()});});
muteBtn.addEventListener("click",function(){var p=preferences[activeConversation]||{};saveConversationPreference({is_muted:!p.is_muted});});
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
 await loadConversations();
 var requested=new URLSearchParams(location.search).get("conversation_id");
 if(requested&&conversations.some(function(c){return c.id===requested;}))await openConversation(requested);
 if(requested)await db.from("member_notifications").update({read_at:new Date().toISOString()}).eq("recipient_id",user.id).eq("kind","new_message").eq("conversation_id",requested).is("read_at",null);
 status("Private messaging is ready. Messages are visible only to conversation participants.");
 document.getElementById("logout").addEventListener("click",function(e){e.preventDefault();RMS.logout();});
}
document.addEventListener("DOMContentLoaded",function(){init().catch(function(e){status("Messaging could not start: "+(e&&e.message||"Please refresh."));});});
})();