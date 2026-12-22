(function(){
"use strict";
var db=window.RMS&&RMS.init(),user=null,rows=[],busy={};
var statusEl=document.getElementById("following-status"),grid=document.getElementById("following-grid"),empty=document.getElementById("following-empty"),count=document.getElementById("following-count"),search=document.getElementById("following-search");
function status(s){statusEl.textContent=s||"";}
function el(tag,cls,txt){var n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n;}
function memberName(p){return p.full_name||p.username||"IronTeal member";}
function render(){
 var q=search.value.trim().toLowerCase();
 var filtered=rows.filter(function(p){return [p.full_name,p.username,p.location].join(" ").toLowerCase().includes(q);});
 grid.replaceChildren();count.textContent=filtered.length+" "+(filtered.length===1?"member":"members")+(q?" matching":" followed");
 empty.hidden=filtered.length!==0;
 filtered.forEach(function(p){
  var card=el("article","following-card"),name=memberName(p);
  if(p.avatar_url&&/^https:\/\//i.test(p.avatar_url)){var img=el("img","following-avatar");img.src=p.avatar_url;img.alt="";img.loading="lazy";img.onerror=function(){img.replaceWith(el("span","following-avatar",name.charAt(0).toUpperCase()));};card.appendChild(img);}
  else card.appendChild(el("span","following-avatar",name.charAt(0).toUpperCase()));
  var info=el("div","following-info"),h=el("h2"),a=el("a","",name);a.href="profile-view.html?id="+encodeURIComponent(p.id);h.appendChild(a);info.appendChild(h);
  if(p.username)info.appendChild(el("p","following-handle","@"+p.username));
  if(p.location)info.appendChild(el("p","following-location",p.location));
  var actions=el("div","following-actions"),unfollow=el("button","btn alt","Unfollow");unfollow.type="button";unfollow.disabled=!!busy[p.id];
  unfollow.addEventListener("click",function(){unfollowMember(p.id);});actions.appendChild(unfollow);
  var view=el("a","btn","View profile");view.href=a.href;actions.appendChild(view);
  info.appendChild(actions);card.appendChild(info);grid.appendChild(card);
 });
}
async function load(){
 if(!db){status("Following is unavailable because the member service did not start.");return;}
 var session=await db.auth.getSession();user=session.data&&session.data.session&&session.data.session.user;
 if(!user){location.replace("login.html?next=following.html");return;}
 status("Loading members you follow…");
 var links=await db.from("member_follows").select("followed_id,created_at").eq("follower_id",user.id).order("created_at",{ascending:false});
 if(links.error){status(/member_follows|permission|schema cache/i.test(links.error.message||"")?"Your following list could not load. Confirm Migration 24 is installed and the member-follows policies are active.":"Could not load your following list. Please refresh and try again.");return;}
 if(!links.data||!links.data.length){rows=[];render();status("Your following list is ready.");return;}
 var ids=links.data.map(function(x){return x.followed_id;});
 var people=await db.from("profiles").select("id,full_name,username,avatar_url,location,role").in("id",ids);
 if(people.error){status("Your follows loaded, but member profiles could not be displayed. Please try again.");return;}
 var byId={};(people.data||[]).forEach(function(p){byId[p.id]=p;});
 rows=ids.map(function(id){return byId[id];}).filter(Boolean);render();status("Your following list is up to date.");
}
async function unfollowMember(id){
 if(busy[id])return;busy[id]=true;render();
 var result=await db.from("member_follows").delete().eq("follower_id",user.id).eq("followed_id",id);
 busy[id]=false;
 if(result.error){status("Could not unfollow this member. Please try again.");render();return;}
 rows=rows.filter(function(p){return p.id!==id;});render();status("Member removed from your following list.");
}
search.addEventListener("input",render);
load().catch(function(e){status("Following could not load: "+(e&&e.message||"Please refresh the page."));});
})();