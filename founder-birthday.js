(function(){
"use strict";
var state=document.getElementById("release-state"),feature=document.getElementById("founder-feature"),portrait=document.querySelector("#founder-portrait img");
var preview=new URLSearchParams(location.search).get("preview")==="1"&&location.hostname!=="ironteal.pages.dev"&&!/(^|\.)ironteal\.com$/i.test(location.hostname);
var start=Date.parse("2027-01-01T05:00:00Z"),end=Date.parse("2027-01-01T21:00:00Z");
function message(value){if(state)state.textContent=value;}
function showFeature(){if(feature)feature.hidden=false;if(state)state.hidden=true;}
async function init(){
 var now=Date.now(),live=now>=start&&now<end;
 if(!preview&&now<start){message("This Founder’s Birthday Special is scheduled for 01 January 2027 at 08:00 EAT. It is not yet publicly available.");window.setTimeout(init,Math.max(1000,start-now+250));return;}
 if(!preview&&now>=end){message("The Founder’s Birthday Special release window has ended.");return;}
 if(!preview&&!live)return;
 var src=portrait&&portrait.getAttribute("data-portrait-path");
 if(!src){message("The approved founder portrait is not configured. Publication remains on hold.");return;}
 try{
  var response=await fetch(src,{method:"HEAD",cache:"no-store"});
  if(!response.ok)throw new Error("Portrait unavailable");
  portrait.src=src;
  portrait.addEventListener("error",function(){message("The approved founder portrait could not be loaded. Publication remains on hold.");if(feature)feature.hidden=true;if(state)state.hidden=false;});
  portrait.addEventListener("load",showFeature,{once:true});
  if(portrait.complete&&portrait.naturalWidth>0)showFeature();
  else if(preview){var pending=document.createElement("div");pending.className="fb-portrait-pending";pending.textContent="Authentic founder portrait preview slot — awaiting the original photograph.";portrait.parentNode.replaceChild(pending,portrait);}
 }catch(e){
  if(preview){var pending=document.createElement("div");pending.className="fb-portrait-pending";pending.textContent="Authentic founder portrait preview slot — awaiting the original photograph.";portrait.parentNode.replaceChild(pending,portrait);showFeature();}
  else message("The approved founder portrait has not been added. Publication remains on hold until the original photograph is available.");
 }
}
init();
})();