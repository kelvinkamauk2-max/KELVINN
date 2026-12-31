(function(){
"use strict";
var START=Date.parse("2026-12-31T21:00:00Z"); // 01 Jan 2027 00:00 EAT
var END=Date.parse("2027-01-01T21:00:00Z");   // 02 Jan 2027 00:00 EAT
// Reversible kill switch: set false to suppress the entire one-day spotlight.
window.IT_FOUNDER_BIRTHDAY_SPOTLIGHT_ENABLED=true;
window.IT_FOUNDER_BIRTHDAY_SPOTLIGHT_ACTIVE=function(){var now=Date.now(),production=location.hostname==="ironteal.pages.dev",preview=!production&&location.hostname.endsWith(".pages.dev")&&new URLSearchParams(location.search).get("founderSpotlightPreview")==="1";return window.IT_FOUNDER_BIRTHDAY_SPOTLIGHT_ENABLED===true&&(preview||(now>=START&&now<END));};
function refresh(){var active=window.IT_FOUNDER_BIRTHDAY_SPOTLIGHT_ACTIVE();document.documentElement.dataset.founderBirthdaySpotlight=active?"visible":"inactive";var panel=document.getElementById("founder-birthday-spotlight");if(panel)panel.hidden=!active;var legend=document.getElementById("founder-marker-legend");if(legend)legend.hidden=!active;}
refresh();window.setInterval(refresh,30000);
})();
