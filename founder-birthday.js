(function(){
"use strict";
var start=Date.parse("2026-12-31T20:45:00Z");
var end=Date.parse("2027-01-01T21:00:00Z");
var isProduction=location.hostname==="ironteal.pages.dev";
var preview=!isProduction&&location.hostname.endsWith(".pages.dev")&&new URLSearchParams(location.search).get("campaignPreview")==="1";
function refreshVisibility(){
var show=Date.now()>=start&&Date.now()<end||preview;
document.documentElement.dataset.founderBirthday=show?"visible":"scheduled";
var featurePage=document.querySelector(".founder-birthday-page main");if(featurePage)featurePage.hidden=!show;
var home=document.getElementById("founder-birthday-campaign");if(home)home.hidden=!show;
var globe=document.getElementById("founder-birthday-spotlight");if(globe)globe.hidden=!show;
}
refreshVisibility();
window.setInterval(refreshVisibility,30000);
})();