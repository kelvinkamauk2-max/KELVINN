(function () {
  "use strict";
  var root=document.getElementById("home-context-brief");
  if(!root)return;
  var lead=document.getElementById("lead-story");
  var title=root.querySelector("#home-context-story-title");
  var dek=root.querySelector("#home-context-story-dek");
  var link=root.querySelector("#home-context-story-link");
  function sync(){
    if(!lead||!title||!dek||!link)return false;
    var headline=lead.querySelector("h3 a");
    if(!headline||!headline.textContent.trim())return false;
    title.textContent=headline.textContent.trim();
    var summary=lead.querySelector("p.muted");
    dek.textContent=summary&&summary.textContent.trim()?summary.textContent.trim():"Open the published report to read the confirmed details and source context.";
    link.href=headline.getAttribute("href")||"published.html";
    link.textContent="Read the full report →";
    return true;
  }
  if(sync())return;
  var observer=new MutationObserver(function(){if(sync())observer.disconnect();});
  if(lead)observer.observe(lead,{childList:true,subtree:true,characterData:true});
  window.setTimeout(function(){observer.disconnect();},10000);
})();
