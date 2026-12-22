/* IronTeal public member directory. Only fields explicitly allowed for public profiles are requested. */
(function(){
 "use strict";
 var sb=window.RMS&&RMS.init();
 var grid=document.getElementById("member-grid");
 var search=document.getElementById("member-search");
 var count=document.getElementById("community-count");
 var empty=document.getElementById("community-empty");
 var error=document.getElementById("community-error");
 var clear=document.getElementById("clear-search");
 var rows=[];
 function initials(name){return String(name||"IT").trim().split(" ").filter(Boolean).slice(0,2).map(function(x){return x.charAt(0).toUpperCase();}).join("")||"IT";}
 function el(tag,cls,txt){var n=document.createElement(tag);if(cls)n.className=cls;if(txt!=null)n.textContent=txt;return n;}
 function render(){
  var q=search.value.trim().toLowerCase();
  var filtered=rows.filter(function(p){return [p.full_name,p.username,p.location,p.about].join(" ").toLowerCase().indexOf(q)!==-1;});
  grid.textContent="";
  count.textContent=filtered.length+" "+(filtered.length===1?"member":"members")+(q?" matching your search":" in the community");
  empty.hidden=filtered.length!==0;
  clear.hidden=!q;
  filtered.forEach(function(p){
   var card=el("article","member-card");
   var name=p.full_name||p.username||"IronTeal member";
   if(p.avatar_url&&(p.avatar_url.indexOf("https://")===0||p.avatar_url.indexOf("http://")===0)){
    var img=el("img","member-avatar");img.src=p.avatar_url;img.alt="";img.loading="lazy";img.onerror=function(){var f=el("span","member-avatar-fallback",initials(name));img.replaceWith(f);};card.appendChild(img);
   }else card.appendChild(el("span","member-avatar-fallback",initials(name)));
   var info=el("div","member-info");
   var h=el("h2");var a=el("a","",name);a.href="profile-view.html?id="+encodeURIComponent(p.id);h.appendChild(a);info.appendChild(h);
   if(p.username)info.appendChild(el("p","member-handle","@"+p.username));
   if(p.location)info.appendChild(el("p","member-location",p.location));
   if(p.about)info.appendChild(el("p","member-bio",p.about));
   var role=p.role==="journalist"?"Journalist":p.role==="editor"||p.role==="admin"?"Editorial team":"Reader";
   info.appendChild(el("span","member-role",role));
   card.appendChild(info);grid.appendChild(card);
  });
 }
 if(!sb){count.textContent="The community directory is temporarily unavailable.";return;}
 sb.auth.getSession().then(function(r){
  var user=r.data&&r.data.session&&r.data.session.user;
  if(user){document.getElementById("my-profile").hidden=false;document.getElementById("join-link").hidden=true;}
 });
 sb.from("profiles")
  .select("id,full_name,about,username,avatar_url,location,role")
  .in("role",["reader","journalist","editor","admin"])
  .order("full_name",{ascending:true})
  .limit(200)
  .then(function(r){
   if(r.error){count.textContent="Could not load community members.";error.textContent="Please refresh the page and try again.";return;}
   rows=r.data||[];render();
  });
 search.addEventListener("input",render);
 clear.addEventListener("click",function(){search.value="";render();search.focus();});
})();
