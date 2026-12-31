(function(){
"use strict";
var panel=document.getElementById("founder-birthday-home");
if(!panel)return;
var link=panel.querySelector("a");
var query=new URLSearchParams(location.search);
var preview=query.get("preview")==="1"&&location.hostname!=="ironteal.pages.dev"&&!/(^|\.)(?:ironteal\.com|ironteal\.eu\.org)$/i.test(location.hostname);
var start=Date.parse("2027-01-01T05:00:00Z"),end=Date.parse("2027-01-01T21:00:00Z"),releaseTimer=null;
function setVisible(visible){
 panel.hidden=!visible;
 if(link)link.href=preview?"founder-birthday.html?preview=1":"founder-birthday.html";
}
async function update(){
 var now=Date.now();
 if(preview){setVisible(true);return;}
 if(now<start){
  setVisible(false);
  if(releaseTimer)window.clearTimeout(releaseTimer);
  releaseTimer=window.setTimeout(update,Math.max(1000,start-now+250));
  return;
 }
 if(now>=end){setVisible(false);return;}
 try{
  var response=await fetch("assets/founder-kelvin-kamau.jpg",{method:"HEAD",cache:"no-store"});
  if(response.ok){setVisible(true);return;}
 }catch(e){}
 setVisible(false);
 // Keep the panel hidden until the approved portrait is supplied; refresh the page after adding it.
}
update();
})();