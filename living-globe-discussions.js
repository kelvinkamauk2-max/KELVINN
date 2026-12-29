(function(){
"use strict";
var root=document.getElementById("globe-discussions");
if(!root)return;
var status=root.querySelector("[data-discussion-status]");
var feed=root.querySelector("[data-discussion-feed]");
var composer=root.querySelector("[data-discussion-composer]");
var login=root.querySelector("[data-discussion-login]");\nvar memberStatus=root.querySelector("[data-discussion-member-status]");
var form=root.querySelector("form");
var reportReason=["harassment","spam","misinformation","hate","other"];
var emojis=["👍","❤️","😂","😮","👏","💡"];
var sb=null,user=null,canPost=false,posts=[],reactions=[],channel=null;
function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function say(message){if(status)status.textContent=message;}
function dateLabel(value){var d=new Date(value);return isNaN(d.getTime())?"":d.toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});}
function isMember(){return !!user&&canPost;}
function makeReaction(post,emoji){
var row=reactions.filter(function(r){return r.discussion_id===post.id&&r.emoji===emoji;});
var mine=!!user&&row.some(function(r){return r.user_id===user.id;});
var b=el("button","globe-discussion-action",emoji+" "+row.length);b.type="button";b.setAttribute("aria-pressed",String(mine));b.disabled=!isMember();
b.addEventListener("click",async function(){
 if(!user){say("Sign in to react to a discussion.");return;}
 b.disabled=true;
 var result=mine
  ?await sb.from("living_globe_discussion_reactions").delete().eq("discussion_id",post.id).eq("user_id",user.id).eq("emoji",emoji)
  :await sb.from("living_globe_discussion_reactions").insert({discussion_id:post.id,user_id:user.id,emoji:emoji});
 b.disabled=false;
 if(result.error){say(result.error.message);return;}
 await load();
});
return b;
}
function reportForm(post){
var wrap=el("form","globe-discussion-report");wrap.hidden=true;
var label=el("label","", "Report this discussion");var select=document.createElement("select");select.required=true;
reportReason.forEach(function(v){var o=el("option","",v.charAt(0).toUpperCase()+v.slice(1));o.value=v;select.append(o);});
var detail=el("textarea");detail.maxLength=1000;detail.placeholder="Optional details (up to 1,000 characters)";
var send=el("button","globe-discussion-button","Submit report");send.type="submit";
var cancel=el("button","globe-discussion-action","Cancel");cancel.type="button";cancel.addEventListener("click",function(){wrap.hidden=true;});
label.append(select);wrap.append(label,detail,send,cancel);
wrap.addEventListener("submit",async function(e){
 e.preventDefault();if(!user){say("Sign in to report a discussion.");return;}
 send.disabled=true;
 var r=await sb.from("living_globe_discussion_reports").insert({discussion_id:post.id,reporter_id:user.id,reason:select.value,details:detail.value.trim()});
 send.disabled=false;
 if(r.error){say(r.error.message);return;}
 say("Thank you. Your report has been sent to the moderation team.");wrap.hidden=true;
});
return wrap;
}
function renderPost(post,replies){
var card=el("article","globe-discussion-card");
var meta=el("div","globe-discussion-meta");
meta.append(el("span","globe-discussion-author",post.author_name||"IronTeal reader"));
meta.append(el("span","globe-discussion-chip",post.topic||"General"));
meta.append(el("span","",post.region_label||"Global"));
meta.append(el("time","",dateLabel(post.created_at)));
card.append(meta,el("p","globe-discussion-text",post.body));
var actions=el("div","globe-discussion-card-actions");
emojis.forEach(function(emoji){actions.append(makeReaction(post,emoji));});
if(isMember()&&post.author_id!==user.id){var report=el("button","globe-discussion-action","Report");report.type="button";var reportPanel=reportForm(post);report.addEventListener("click",function(){reportPanel.hidden=!reportPanel.hidden;});actions.append(report);card.append(actions,reportPanel);}else card.append(actions);
if(user){
 var reply=el("button","globe-discussion-action","Reply");reply.type="button";reply.addEventListener("click",function(){
  var target=root.querySelector("#globe-discussion-body");if(target){target.value="@"+(post.author_name||"member")+" ";target.focus();root.querySelector("[name=parent_id]").value=post.id;}
 });actions.append(reply);
}
if(replies&&replies.length){var thread=el("div","globe-discussion-replies");replies.forEach(function(r){var node=el("article","globe-discussion-reply");var m=el("div","globe-discussion-meta");m.append(el("span","globe-discussion-author",r.author_name||"IronTeal reader"),el("time","",dateLabel(r.created_at)));node.append(m,el("p","globe-discussion-text",r.body));thread.append(node);});card.append(thread);}
return card;
}
function render(){
feed.replaceChildren();
var top=posts.filter(function(p){return !p.parent_id;});
if(!top.length){feed.append(el("p","globe-discussion-empty","No discussions yet. Start the first global conversation."));return;}
top.forEach(function(post){feed.append(renderPost(post,posts.filter(function(p){return p.parent_id===post.id;})));});
}
async function load(){
var p=await sb.from("living_globe_discussions").select("id,parent_id,author_id,author_name,region_key,region_label,topic,body,status,created_at").eq("status","visible").order("created_at",{ascending:false}).limit(100);
if(p.error){say("Discussions are unavailable until the Living Globe discussion database migration is applied.");feed.replaceChildren(el("p","globe-discussion-empty","The discussion service is not active yet. The globe and newsroom feed remain available."));return;}
posts=p.data||[];
var ids=posts.map(function(x){return x.id;});
if(ids.length){var r=await sb.from("living_globe_discussion_reactions").select("discussion_id,user_id,emoji").in("discussion_id",ids);if(!r.error)reactions=r.data||[];}
render();say("Community discussion · "+posts.length+" posts");
}
function setSignedIn(){
composer.hidden=!isMember();
login.hidden=!!user;
if(memberStatus)memberStatus.hidden=!user||canPost;
}
async function refreshAccess(){
canPost=false;
if(!user)return;
var access=await sb.rpc("has_reading_access");
canPost=!access.error&&access.data===true;
}
async function init(){
if(window.IT_LIVING_GLOBE_DISCUSSIONS_ENABLED!==true){
 say("Community discussions are being prepared");
 feed.replaceChildren(el("p","globe-discussion-empty","A separate, account-connected discussion space is in development. It will not use private messages or change newsroom publishing."));
 return;
}
if(!window.SUPABASE_URL||!window.SUPABASE_ANON_KEY){say("Member discussion service is not configured.");return;}
async function connect(){
 if(!window.supabase){
  var script=document.createElement("script");
  script.src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
  script.onload=connect;
  script.onerror=function(){say("Member discussion service could not load. The globe remains available.");};
  document.head.append(script);
  return;
 }
 sb=window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY);
 var s=await sb.auth.getSession();user=s.data&&s.data.session?s.data.session.user:null;await refreshAccess();setSignedIn();
 await load();
 channel=sb.channel("it-living-globe-discussions")
  .on("postgres_changes",{event:"*",schema:"public",table:"living_globe_discussions"},load)
  .on("postgres_changes",{event:"*",schema:"public",table:"living_globe_discussion_reactions"},load)
  .subscribe();
 sb.auth.onAuthStateChange(async function(_event,session){user=session?session.user:null;await refreshAccess();setSignedIn();load();});
}
connect();
}
form.addEventListener("submit",async function(e){
 e.preventDefault();if(!isMember()){say(user?"Your account does not have permission to post here.":"Sign in to join the conversation.");return;}
 var body=root.querySelector("#globe-discussion-body").value.trim();
 var region=root.querySelector("[name=region]").value;
 var topic=root.querySelector("[name=topic]").value;
 var parent=root.querySelector("[name=parent_id]").value||null;
 if(!body){say("Write a message before posting.");return;}
 var button=form.querySelector("button[type=submit]");button.disabled=true;
 var r=await sb.from("living_globe_discussions").insert({parent_id:parent,region_key:region,region_label:region==="world"?"Global":region.replace(/-/g," ").replace(/\b\w/g,function(c){return c.toUpperCase();}),topic:topic,body:body});
 button.disabled=false;
 if(r.error){say(r.error.message);return;}
 form.reset();root.querySelector("[name=parent_id]").value="";say("Your discussion has been posted.");await load();
});
init();
})();