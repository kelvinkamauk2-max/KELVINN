(function(){
"use strict";
var start=Date.parse("2026-12-31T20:45:00Z");
var end=Date.parse("2027-01-01T21:00:00Z");
var host=location.hostname;
var isProduction=host==="ironteal.pages.dev";
var preview=!isProduction&&host.endsWith(".pages.dev")&&new URLSearchParams(location.search).get("campaignPreview")==="1";
function refreshVisibility(){
var show=(Date.now()>=start&&Date.now()<end)||preview;
document.documentElement.dataset.founderBirthday=show?"visible":"scheduled";
var page=document.querySelector(".founder-birthday-page main");if(page)page.hidden=!show;
var placementPreview=document.getElementById("fb-placement-preview");if(placementPreview)placementPreview.hidden=!preview;
var home=document.getElementById("founder-birthday-campaign");if(home)home.hidden=!show;
var globe=document.getElementById("founder-birthday-spotlight");if(globe)globe.hidden=!show;
var legend=document.getElementById("founder-marker-legend");if(legend)legend.hidden=!show;
document.dispatchEvent(new CustomEvent("founder-birthday-visibility",{detail:{visible:show}}));
}
refreshVisibility();window.setInterval(refreshVisibility,30000);
})();