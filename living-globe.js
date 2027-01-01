(function(){
"use strict";
var FEED_URL="news.json",REFRESH_MS=300000,MAX_ITEMS=240;
var stories=[],selectedId=null,activeCategory="All",searchTerm="",globe=null,rotationPaused=false,locationGroups=[],tickerIndex=0,selectedFounderSpotlight=false,founderMarkerLive=null;
var list=document.getElementById("story-list"),detail=document.getElementById("story-detail"),search=document.getElementById("story-search");
var locations=[
{key:"gaza",label:"Gaza City, Palestine",precision:"City-level",lat:31.5017,lng:34.4668,aliases:["Gaza City","Gaza"]},
{key:"nairobi",label:"Nairobi, Kenya",precision:"City-level",lat:-1.2864,lng:36.8172,aliases:["Nairobi"]},
{key:"mombasa",label:"Mombasa, Kenya",precision:"City-level",lat:-4.0435,lng:39.6682,aliases:["Mombasa"]},
{key:"lagos",label:"Lagos, Nigeria",precision:"City-level",lat:6.5244,lng:3.3792,aliases:["Lagos"]},
{key:"geneva",label:"Geneva, Switzerland",precision:"City-level",lat:46.2044,lng:6.1432,aliases:["Geneva"]},
{key:"tokyo",label:"Tokyo, Japan",precision:"City-level",lat:35.6762,lng:139.6503,aliases:["Tokyo"]},
{key:"sao-paulo",label:"São Paulo, Brazil",precision:"City-level",lat:-23.5505,lng:-46.6333,aliases:["Sao Paulo","São Paulo"]},
{key:"new-york",label:"New York, United States",precision:"City-level",lat:40.7128,lng:-74.006,aliases:["New York City","New York"]},
{key:"havana",label:"Havana, Cuba",precision:"City-level",lat:23.1136,lng:-82.3666,aliases:["Havana"]},
{key:"mokha",label:"Mokha, Yemen",precision:"City-level",lat:13.319,lng:43.247,aliases:["Mokha","Mocha"]},
{key:"kyiv",label:"Kyiv, Ukraine",precision:"City-level",lat:50.4501,lng:30.5234,aliases:["Kyiv","Kiev"]},
{key:"london",label:"London, United Kingdom",precision:"City-level",lat:51.5072,lng:-0.1276,aliases:["London"]},
{key:"paris",label:"Paris, France",precision:"City-level",lat:48.8566,lng:2.3522,aliases:["Paris"]},
{key:"berlin",label:"Berlin, Germany",precision:"City-level",lat:52.52,lng:13.405,aliases:["Berlin"]},
{key:"moscow",label:"Moscow, Russia",precision:"City-level",lat:55.7558,lng:37.6173,aliases:["Moscow"]},
{key:"beijing",label:"Beijing, China",precision:"City-level",lat:39.9042,lng:116.4074,aliases:["Beijing"]},
{key:"taipei",label:"Taipei, Taiwan",precision:"City-level",lat:25.033,lng:121.5654,aliases:["Taipei"]},
{key:"seoul",label:"Seoul, South Korea",precision:"City-level",lat:37.5665,lng:126.978,aliases:["Seoul"]},
{key:"sydney",label:"Sydney, Australia",precision:"City-level",lat:-33.8688,lng:151.2093,aliases:["Sydney"]},
{key:"delhi",label:"New Delhi, India",precision:"City-level",lat:28.6139,lng:77.209,aliases:["New Delhi","Delhi"]},
{key:"mumbai",label:"Mumbai, India",precision:"City-level",lat:19.076,lng:72.8777,aliases:["Mumbai"]},
{key:"islamabad",label:"Islamabad, Pakistan",precision:"City-level",lat:33.6844,lng:73.0479,aliases:["Islamabad"]},
{key:"dhaka",label:"Dhaka, Bangladesh",precision:"City-level",lat:23.8103,lng:90.4125,aliases:["Dhaka"]},
{key:"bangkok",label:"Bangkok, Thailand",precision:"City-level",lat:13.7563,lng:100.5018,aliases:["Bangkok"]},
{key:"hanoi",label:"Hanoi, Vietnam",precision:"City-level",lat:21.0278,lng:105.8342,aliases:["Hanoi"]},
{key:"jakarta",label:"Jakarta, Indonesia",precision:"City-level",lat:-6.2088,lng:106.8456,aliases:["Jakarta"]},
{key:"manila",label:"Manila, Philippines",precision:"City-level",lat:14.5995,lng:120.9842,aliases:["Manila"]},
{key:"singapore",label:"Singapore",precision:"City-level",lat:1.3521,lng:103.8198,aliases:["Singapore"]},
{key:"toronto",label:"Toronto, Canada",precision:"City-level",lat:43.6532,lng:-79.3832,aliases:["Toronto"]},
{key:"washington",label:"Washington, United States",precision:"City-level",lat:38.9072,lng:-77.0369,aliases:["Washington DC","Washington, D.C."]},
{key:"los-angeles",label:"Los Angeles, United States",precision:"City-level",lat:34.0522,lng:-118.2437,aliases:["Los Angeles"]},
{key:"mexico-city",label:"Mexico City, Mexico",precision:"City-level",lat:19.4326,lng:-99.1332,aliases:["Mexico City"]},
{key:"bogota",label:"Bogotá, Colombia",precision:"City-level",lat:4.711,lng:-74.0721,aliases:["Bogota","Bogotá"]},
{key:"lima",label:"Lima, Peru",precision:"City-level",lat:-12.0464,lng:-77.0428,aliases:["Lima"]},
{key:"santiago",label:"Santiago, Chile",precision:"City-level",lat:-33.4489,lng:-70.6693,aliases:["Santiago"]},
{key:"buenos-aires",label:"Buenos Aires, Argentina",precision:"City-level",lat:-34.6037,lng:-58.3816,aliases:["Buenos Aires"]},
{key:"jerusalem",label:"Jerusalem",precision:"City-level",lat:31.7683,lng:35.2137,aliases:["Jerusalem"]},
{key:"tel-aviv",label:"Tel Aviv, Israel",precision:"City-level",lat:32.0853,lng:34.7818,aliases:["Tel Aviv"]},
{key:"tehran",label:"Tehran, Iran",precision:"City-level",lat:35.6892,lng:51.389,aliases:["Tehran"]},
{key:"baghdad",label:"Baghdad, Iraq",precision:"City-level",lat:33.3152,lng:44.3661,aliases:["Baghdad"]},
{key:"beirut",label:"Beirut, Lebanon",precision:"City-level",lat:33.8938,lng:35.5018,aliases:["Beirut"]},
{key:"damascus",label:"Damascus, Syria",precision:"City-level",lat:33.5138,lng:36.2765,aliases:["Damascus"]},
{key:"khartoum",label:"Khartoum, Sudan",precision:"City-level",lat:15.5007,lng:32.5599,aliases:["Khartoum"]},
{key:"port-sudan",label:"Port Sudan, Sudan",precision:"City-level",lat:19.6158,lng:37.2164,aliases:["Port Sudan"]},
{key:"addis-ababa",label:"Addis Ababa, Ethiopia",precision:"City-level",lat:8.9806,lng:38.7578,aliases:["Addis Ababa"]},
{key:"kampala",label:"Kampala, Uganda",precision:"City-level",lat:0.3476,lng:32.5825,aliases:["Kampala"]},
{key:"dar-es-salaam",label:"Dar es Salaam, Tanzania",precision:"City-level",lat:-6.7924,lng:39.2083,aliases:["Dar es Salaam"]},
{key:"accra",label:"Accra, Ghana",precision:"City-level",lat:5.6037,lng:-0.187,aliases:["Accra"]},
{key:"abuja",label:"Abuja, Nigeria",precision:"City-level",lat:9.0765,lng:7.3986,aliases:["Abuja"]},
{key:"johannesburg",label:"Johannesburg, South Africa",precision:"City-level",lat:-26.2041,lng:28.0473,aliases:["Johannesburg"]},
{key:"cape-town",label:"Cape Town, South Africa",precision:"City-level",lat:-33.9249,lng:18.4241,aliases:["Cape Town"]},
{key:"kinshasa",label:"Kinshasa, DR Congo",precision:"City-level",lat:-4.4419,lng:15.2663,aliases:["Kinshasa"]},
{key:"tripoli",label:"Tripoli, Libya",precision:"City-level",lat:32.8872,lng:13.1913,aliases:["Tripoli"]},
{key:"cairo",label:"Cairo, Egypt",precision:"City-level",lat:30.0444,lng:31.2357,aliases:["Cairo"]},
{key:"casablanca",label:"Casablanca, Morocco",precision:"City-level",lat:33.5731,lng:-7.5898,aliases:["Casablanca"]},
{key:"dakar",label:"Dakar, Senegal",precision:"City-level",lat:14.7167,lng:-17.4677,aliases:["Dakar"]},
{key:"hargeisa",label:"Hargeisa, Somaliland",precision:"City-level",lat:9.5624,lng:44.077,aliases:["Hargeisa"]},
{key:"cuba",label:"Cuba",precision:"Country-level",lat:21.5218,lng:-77.7812,aliases:["Cuba"]},
{key:"ukraine",label:"Ukraine",precision:"Country-level",lat:48.3794,lng:31.1656,aliases:["Ukraine"]},
{key:"kenya",label:"Kenya",precision:"Country-level",lat:0.0236,lng:37.9062,aliases:["Kenya"]},
{key:"nigeria",label:"Nigeria",precision:"Country-level",lat:9.082,lng:8.6753,aliases:["Nigeria"]},
{key:"japan",label:"Japan",precision:"Country-level",lat:36.2048,lng:138.2529,aliases:["Japan"]},
{key:"switzerland",label:"Switzerland",precision:"Country-level",lat:46.8182,lng:8.2275,aliases:["Switzerland"]},
{key:"brazil",label:"Brazil",precision:"Country-level",lat:-14.235,lng:-51.9253,aliases:["Brazil"]},
{key:"united-states",label:"United States",precision:"Country-level",lat:39.8283,lng:-98.5795,aliases:["United States","U.S.A.","USA","U.S."]},
{key:"yemen",label:"Yemen",precision:"Country-level",lat:15.5527,lng:48.5164,aliases:["Yemen"]},
{key:"united-kingdom",label:"United Kingdom",precision:"Country-level",lat:55.3781,lng:-3.436,aliases:["United Kingdom","Britain","British","UK"]},
{key:"france",label:"France",precision:"Country-level",lat:46.2276,lng:2.2137,aliases:["France"]},
{key:"germany",label:"Germany",precision:"Country-level",lat:51.1657,lng:10.4515,aliases:["Germany"]},
{key:"russia",label:"Russia",precision:"Country-level",lat:61.524,lng:105.3188,aliases:["Russia"]},
{key:"china",label:"China",precision:"Country-level",lat:35.8617,lng:104.1954,aliases:["China"]},
{key:"taiwan",label:"Taiwan",precision:"Country-level",lat:23.6978,lng:120.9605,aliases:["Taiwan"]},
{key:"south-korea",label:"South Korea",precision:"Country-level",lat:35.9078,lng:127.7669,aliases:["South Korea"]},
{key:"australia",label:"Australia",precision:"Country-level",lat:-25.2744,lng:133.7751,aliases:["Australia"]},
{key:"india",label:"India",precision:"Country-level",lat:20.5937,lng:78.9629,aliases:["India"]},
{key:"pakistan",label:"Pakistan",precision:"Country-level",lat:30.3753,lng:69.3451,aliases:["Pakistan"]},
{key:"bangladesh",label:"Bangladesh",precision:"Country-level",lat:23.685,lng:90.3563,aliases:["Bangladesh"]},
{key:"thailand",label:"Thailand",precision:"Country-level",lat:15.87,lng:100.9925,aliases:["Thailand"]},
{key:"vietnam",label:"Vietnam",precision:"Country-level",lat:14.0583,lng:108.2772,aliases:["Vietnam"]},
{key:"indonesia",label:"Indonesia",precision:"Country-level",lat:-0.7893,lng:113.9213,aliases:["Indonesia"]},
{key:"philippines",label:"Philippines",precision:"Country-level",lat:12.8797,lng:121.774,aliases:["Philippines"]},
{key:"canada",label:"Canada",precision:"Country-level",lat:56.1304,lng:-106.3468,aliases:["Canada"]},
{key:"mexico",label:"Mexico",precision:"Country-level",lat:23.6345,lng:-102.5528,aliases:["Mexico"]},
{key:"colombia",label:"Colombia",precision:"Country-level",lat:4.5709,lng:-74.2973,aliases:["Colombia"]},
{key:"peru",label:"Peru",precision:"Country-level",lat:-9.19,lng:-75.0152,aliases:["Peru"]},
{key:"chile",label:"Chile",precision:"Country-level",lat:-35.6751,lng:-71.543,aliases:["Chile"]},
{key:"argentina",label:"Argentina",precision:"Country-level",lat:-38.4161,lng:-63.6167,aliases:["Argentina"]},
{key:"israel",label:"Israel",precision:"Country-level",lat:31.0461,lng:34.8516,aliases:["Israel"]},
{key:"iran",label:"Iran",precision:"Country-level",lat:32.4279,lng:53.688,aliases:["Iran"]},
{key:"iraq",label:"Iraq",precision:"Country-level",lat:33.2232,lng:43.6793,aliases:["Iraq"]},
{key:"lebanon",label:"Lebanon",precision:"Country-level",lat:33.8547,lng:35.8623,aliases:["Lebanon"]},
{key:"syria",label:"Syria",precision:"Country-level",lat:34.8021,lng:38.9968,aliases:["Syria"]},
{key:"sudan",label:"Sudan",precision:"Country-level",lat:12.8628,lng:30.2176,aliases:["Sudan"]},
{key:"ethiopia",label:"Ethiopia",precision:"Country-level",lat:9.145,lng:40.4897,aliases:["Ethiopia"]},
{key:"uganda",label:"Uganda",precision:"Country-level",lat:1.3733,lng:32.2903,aliases:["Uganda"]},
{key:"tanzania",label:"Tanzania",precision:"Country-level",lat:-6.369,lng:34.8888,aliases:["Tanzania"]},
{key:"ghana",label:"Ghana",precision:"Country-level",lat:7.9465,lng:-1.0232,aliases:["Ghana"]},
{key:"south-africa",label:"South Africa",precision:"Country-level",lat:-30.5595,lng:22.9375,aliases:["South Africa"]},
{key:"libya",label:"Libya",precision:"Country-level",lat:26.3351,lng:17.2283,aliases:["Libya"]},
{key:"egypt",label:"Egypt",precision:"Country-level",lat:26.8206,lng:30.8025,aliases:["Egypt"]},
{key:"morocco",label:"Morocco",precision:"Country-level",lat:31.7917,lng:-7.0926,aliases:["Morocco"]},
{key:"somalia",label:"Somalia",precision:"Country-level",lat:5.1521,lng:46.1996,aliases:["Somalia"]},
{key:"rwanda",label:"Rwanda",precision:"Country-level",lat:-1.9403,lng:29.8739,aliases:["Rwanda"]},
{key:"dr-congo",label:"DR Congo",precision:"Country-level",lat:-4.0383,lng:21.7587,aliases:["Democratic Republic of the Congo","DR Congo","DRC"]},
{key:"south-sudan",label:"South Sudan",precision:"Country-level",lat:6.877,lng:31.307,aliases:["South Sudan"]},
{key:"poland",label:"Poland",precision:"Country-level",lat:51.9194,lng:19.1451,aliases:["Poland"]},
{key:"turkey",label:"Türkiye",precision:"Country-level",lat:38.9637,lng:35.2433,aliases:["Turkey","Türkiye"]},
{key:"spain",label:"Spain",precision:"Country-level",lat:40.4637,lng:-3.7492,aliases:["Spain"]},
{key:"italy",label:"Italy",precision:"Country-level",lat:41.8719,lng:12.5674,aliases:["Italy"]},
{key:"netherlands",label:"Netherlands",precision:"Country-level",lat:52.1326,lng:5.2913,aliases:["Netherlands"]},
{key:"belgium",label:"Belgium",precision:"Country-level",lat:50.5039,lng:4.4699,aliases:["Belgium"]},
{key:"sweden",label:"Sweden",precision:"Country-level",lat:60.1282,lng:18.6435,aliases:["Sweden"]},
{key:"norway",label:"Norway",precision:"Country-level",lat:60.472,lng:8.4689,aliases:["Norway"]},
{key:"finland",label:"Finland",precision:"Country-level",lat:61.9241,lng:25.7482,aliases:["Finland"]},
{key:"greece",label:"Greece",precision:"Country-level",lat:39.0742,lng:21.8243,aliases:["Greece"]},
{key:"haiti",label:"Haiti",precision:"Country-level",lat:18.9712,lng:-72.2852,aliases:["Haiti"]},
{key:"venezuela",label:"Venezuela",precision:"Country-level",lat:6.4238,lng:-66.5897,aliases:["Venezuela"]},
{key:"new-zealand",label:"New Zealand",precision:"Country-level",lat:-40.9006,lng:174.886,aliases:["New Zealand"]}
];
locations.forEach(function(loc){loc.aliases.sort(function(a,b){return b.length-a.length;});});
function $(id){return document.getElementById(id);}
function safeUrl(value){var u=String(value||"").trim();return /^https?:\/\//i.test(u)?u:"";}
function escapeRegExp(value){return value.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");}
function findLocation(story){
var text=(story.headline+" "+story.summary).toLocaleLowerCase();
var ordered=locations.slice().sort(function(a,b){return Math.max.apply(null,b.aliases.map(function(x){return x.length;}))-Math.max.apply(null,a.aliases.map(function(x){return x.length;}));});
for(var i=0;i<ordered.length;i++){var loc=ordered[i];for(var j=0;j<loc.aliases.length;j++){var alias=loc.aliases[j];var re=new RegExp("(^|[^a-z0-9])"+escapeRegExp(alias.toLocaleLowerCase())+"(?=$|[^a-z0-9])","i");if(re.test(text))return loc;}}
return null;
}
function normalizeFeed(payload){
var seen={},out=[];
(payload&&Array.isArray(payload.items)?payload.items:[]).forEach(function(x,index){
var headline=String(x.headline||"").trim(),link=safeUrl(x.link);if(!headline||!link||seen[link])return;seen[link]=1;
var story={id:link,headline:headline,link:link,outlet:String(x.outlet||"Source not named"),category:String(x.category||"World"),date:String(x.date||""),time:String(x.time||""),summary:String(x.summary||"").trim()};
story.location=findLocation(story);out.push(story);
});
out.sort(function(a,b){return (Date.parse(b.time)||0)-(Date.parse(a.time)||0);});
return out.slice(0,MAX_ITEMS);
}
function formatTime(value){var t=Date.parse(value);if(!t)return "";return new Date(t).toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZone:"UTC"})+" UTC";}
function ago(value){var t=Date.parse(value);if(!t)return "";var m=Math.max(0,Math.round((Date.now()-t)/60000));if(m<2)return "Just now";if(m<60)return m+" min ago";if(m<1440)return Math.round(m/60)+" h ago";return Math.round(m/1440)+" d ago";}
function visibleStories(){return stories.filter(function(s){var categoryOk=activeCategory==="All"||s.category.toLowerCase()===activeCategory.toLowerCase();var hay=(s.headline+" "+s.summary+" "+s.outlet+" "+(s.location?s.location.label:"")).toLowerCase();return categoryOk&&(!searchTerm||hay.indexOf(searchTerm)>-1);});}
function groupLocations(items){
var map={};items.forEach(function(s){if(!s.location)return;var key=s.location.key;if(!map[key])map[key]={key:key,label:s.location.label,precision:s.location.precision,lat:s.location.lat,lng:s.location.lng,items:[]};map[key].items.push(s);});
return Object.keys(map).map(function(k){return map[k];});
}
function syncMarkerSelection(){
var selected=stories.find(function(s){return s.id===selectedId;}),activeKey=selected&&selected.location?selected.location.key:"";
document.querySelectorAll(".marker-button").forEach(function(marker){var active=marker.hasAttribute("data-founder-spotlight")?selectedFounderSpotlight:(!selectedFounderSpotlight&&marker.getAttribute("data-location-key")===activeKey);marker.classList.toggle("is-active",active);marker.setAttribute("aria-pressed",String(active));});
}
function selectFounderSpotlight(){
selectedFounderSpotlight=true;syncMarkerSelection();detail.replaceChildren();
var kicker=document.createElement("div");kicker.className="detail-kicker";kicker.textContent="FOUNDER’S BIRTHDAY SPECIAL / NOT A NEWS INCIDENT";
var h=document.createElement("h2");h.textContent="THE FOUNDER’S STORY";
var meta=document.createElement("div");meta.className="detail-meta";meta.textContent="Founder & Publisher of IronTeal · 01 January 2027";
var summary=document.createElement("p");summary.className="detail-summary";summary.textContent="A personal founder feature on resilience, vision and the work behind IronTeal. Still standing. Still building.";
var note=document.createElement("div");note.className="location-note";note.textContent="Founder spotlight · Nairobi, Kenya · City-level location only. This gold marker celebrates a birthday and does not represent a news event.";
var source=document.createElement("div");source.className="source-row";var place=document.createElement("span");place.textContent="IronTeal Founder & Publisher";var a=document.createElement("a");a.className="source-link";a.href="story.html?id=8f31bb0b-510f-4397-a33e-fd342d488167";a.textContent="Open birthday feature";source.append(place,a);
detail.append(kicker,h,meta,summary,note,source);focusLocation({lat:-1.2864,lng:36.8172});
if(window.innerWidth<950)detail.scrollIntoView({behavior:"smooth",block:"nearest"});
}
function activateLocation(group){if(!group)return;if(group.isFounder){selectFounderSpotlight();return;}if(!group.items||!group.items.length)return;selectStory(group.items[0].id,true);}
function updateTicker(){
var button=$("ticker-story");if(!button||!stories.length)return;
var story=stories[tickerIndex%stories.length];button.textContent=story.headline;button.setAttribute("aria-label","Open latest report: "+story.headline);button.onclick=function(){selectStory(story.id,true);};
var meta=$("ticker-meta");if(meta)meta.textContent=[story.outlet,ago(story.time)].filter(Boolean).join(" · ");
tickerIndex=(tickerIndex+1)%stories.length;
}
function renderCategories(){
var box=$("category-filters");box.replaceChildren();var cats=["All"].concat(Array.from(new Set(stories.map(function(s){return s.category;}))).sort());
cats.forEach(function(cat){var b=document.createElement("button");b.type="button";b.textContent=cat;b.setAttribute("aria-pressed",String(activeCategory===cat));b.addEventListener("click",function(){activeCategory=cat;renderCategories();renderList();});box.append(b);});
}
function renderList(){
var items=visibleStories();$("result-count").textContent=items.length+" REPORTS";list.replaceChildren();
if(!items.length){var empty=document.createElement("p");empty.className="empty-state";empty.textContent="No headlines match this filter. Try another topic or search.";list.append(empty);return;}
items.forEach(function(s){var b=document.createElement("button");b.type="button";b.className="story-item";b.setAttribute("aria-current",String(selectedId===s.id));var dot=document.createElement("span");dot.className="story-dot";var body=document.createElement("span");var title=document.createElement("strong");title.textContent=s.headline;var meta=document.createElement("small");meta.textContent=[s.outlet,s.location?s.location.label:"Location not identified",ago(s.time)].filter(Boolean).join(" · ");body.append(title,meta);var time=document.createElement("time");time.textContent=s.category.toUpperCase();b.append(dot,body,time);b.addEventListener("click",function(){selectStory(s.id,true);});list.append(b);});
}
function showEmpty(message){detail.replaceChildren();var wrap=document.createElement("div");wrap.className="empty-detail";var icon=document.createElement("span");icon.textContent="◎";var h=document.createElement("h2");h.textContent="Follow a story";var p=document.createElement("p");p.textContent=message||"Select a marker on the globe or a headline to explore its reporting and open the original source.";wrap.append(icon,h,p);detail.append(wrap);}
function focusLocation(loc){if(!globe||!loc)return;globe.pointOfView({lat:loc.lat,lng:loc.lng,altitude:1.65},900);}
function selectStory(id,moveMap){
var s=stories.find(function(x){return x.id===id;});if(!s)return;selectedFounderSpotlight=false;selectedId=id;renderList();syncMarkerSelection();detail.replaceChildren();
var kicker=document.createElement("div");kicker.className="detail-kicker";kicker.textContent=s.category.toUpperCase()+" / ORIGINAL REPORTING";
var h=document.createElement("h2");h.textContent=s.headline;
var meta=document.createElement("div");meta.className="detail-meta";meta.textContent=[s.outlet,formatTime(s.time)||s.date].filter(Boolean).join(" · ");
var summary=document.createElement("p");summary.className="detail-summary";summary.textContent=s.summary||"Open the original report for the full story.";
detail.append(kicker,h,meta,summary);
var note=document.createElement("div");note.className="location-note";note.textContent=s.location?"Mapped to "+s.location.label+" · "+s.location.precision+". This is an approximate text match, not an exact event pin.":"No clear place was named in the headline or summary, so this report is kept in the feed without a map marker.";detail.append(note);
var source=document.createElement("div");source.className="source-row";var publisher=document.createElement("span");publisher.textContent="Original publisher: "+s.outlet;var a=document.createElement("a");a.className="source-link";a.href=s.link;a.target="_blank";a.rel="noopener noreferrer";a.textContent="Open original report ↗";source.append(publisher,a);detail.append(source);
if(s.location){var group=locationGroups.find(function(g){return g.key===s.location.key;});if(group&&group.items.length>1){var rh=document.createElement("h3");rh.className="related-head";rh.textContent="MORE REPORTS FROM "+s.location.label.toUpperCase();detail.append(rh);group.items.filter(function(x){return x.id!==s.id;}).slice(0,6).forEach(function(x){var rb=document.createElement("button");rb.type="button";rb.className="related-story";var title=document.createElement("span");title.textContent=x.headline;var small=document.createElement("small");small.textContent=x.outlet+" · "+ago(x.time);rb.append(title,small);rb.addEventListener("click",function(){selectStory(x.id,false);});detail.append(rb);});}}
if(moveMap&&s.location)focusLocation(s.location);
if(window.innerWidth<950)detail.scrollIntoView({behavior:"smooth",block:"nearest"});
}
function buildMarkers(){
locationGroups=groupLocations(stories);
$("mapped-total").textContent=locationGroups.length;
if(!globe)return;
var now=Date.now(),isPreview=location.hostname.endsWith(".pages.dev")&&location.hostname!=="ironteal.pages.dev",founderLive=(now>=Date.parse("2026-12-31T20:45:00Z")&&now<Date.parse("2027-01-01T21:00:00Z"))||isPreview;founderMarkerLive=founderLive;var founderLegend=$("founder-marker-legend");if(founderLegend)founderLegend.hidden=!founderLive;
var founderSpotlight={key:"founder-birthday-2027",label:"Founder Birthday Spotlight · Nairobi, Kenya",precision:"Founder spotlight · City-level",lat:-1.2864,lng:36.8172,items:[],isFounder:true};
var markers=founderLive?locationGroups.concat([founderSpotlight]):locationGroups;
globe.pointsData(markers).ringsData(locationGroups);
globe.htmlElementsData(markers);
syncMarkerSelection();
$("map-caption").textContent=locationGroups.length+" STORY LOCATIONS"+(founderLive?" + FOUNDER SPOTLIGHT":"");
}
function updateStats(){
$("headline-total").textContent=stories.length;
$("source-total").textContent=new Set(stories.map(function(s){return s.outlet;})).size;
$("mapped-total").textContent=locationGroups.length;
}
function loadFeed(initial){
var status=$("feed-status"),updated=$("feed-updated");
if(initial)status.textContent="Connecting to the newsroom…";
fetch(FEED_URL+"?refresh="+Date.now(),{cache:"no-store"}).then(function(r){if(!r.ok)throw new Error("Feed returned "+r.status);return r.json();}).then(function(payload){
var next=normalizeFeed(payload);if(!next.length)throw new Error("The newsroom feed has no readable headlines");
var previous=selectedId;stories=next;tickerIndex=0;buildMarkers();renderCategories();renderList();updateStats();updateTicker();
var stamp=payload.updated?formatTime(payload.updated):"Timestamp unavailable";updated.textContent="Feed updated "+stamp+" · checking every 5 minutes";
status.textContent="Newsroom connected";
if(previous&&stories.some(function(s){return s.id===previous;}))selectStory(previous,false);else if(!selectedId)showEmpty();
}).catch(function(err){status.textContent=stories.length?"Showing last loaded headlines":"Newsroom feed unavailable";updated.textContent=stories.length?"Could not refresh. Retrying shortly.":err.message+" · Try reloading the page.";});
}
function initGlobe(){
document.addEventListener("click",function(e){var target=e.target;var marker=target&&target.closest?target.closest(".marker-button"):null;if(!marker)return;e.preventDefault();e.stopPropagation();if(marker.hasAttribute("data-founder-spotlight")){selectFounderSpotlight();return;}var group=locationGroups.find(function(g){return g.key===marker.dataset.locationKey;});activateLocation(group);},true);
if(typeof Globe!=="function"){$("globe").textContent="The 3D globe could not load. Check your connection and reload.";return;}
var el=$("globe");
globe=Globe()(el)
.globeImageUrl("https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg")
.bumpImageUrl("https://unpkg.com/three-globe/example/img/earth-topology.png")
.backgroundColor("rgba(0,0,0,0)")
.showAtmosphere(true).atmosphereColor("#21bba8").atmosphereAltitude(.17)
.pointsMerge(false).pointLat("lat").pointLng("lng").pointColor(function(d){return d.isFounder?"#f3ca73":"#72f4df";}).pointAltitude(function(d){return d.isFounder ? 0.12 : 0.075;}).pointRadius(function(d){return d.isFounder ? 0.85 : 0.48;}).pointResolution(16).pointLabel(function(d){return d.isFounder?"Founder Birthday Spotlight · Nairobi, Kenya":d.label+" · "+d.items.length+" reports";})
.onPointClick(function(d){activateLocation(d);})
.ringsData([]).ringLat("lat").ringLng("lng").ringColor(function(){return function(t){return "rgba(32,198,177,"+(1-t)+")";};}).ringMaxRadius(2.1).ringPropagationSpeed(1.4).ringRepeatPeriod(1900)
.htmlLat("lat").htmlLng("lng").htmlAltitude(function(d){return d.isFounder?0.16:0.08;}).htmlElement(function(d){
var b=document.createElement("button");b.type="button";b.className=d.isFounder?"marker-button founder-marker-button":"marker-button";if(d.isFounder){b.style.position="relative";b.style.zIndex="50";b.dataset.founderSpotlight="true";b.setAttribute("aria-label","Open Kelvin Kamau’s Founder Birthday Spotlight in Nairobi");b.setAttribute("aria-controls","story-detail");b.setAttribute("aria-pressed",String(selectedFounderSpotlight));b.title="Founder Birthday Spotlight · Nairobi, Kenya";b.textContent="★";b.addEventListener("click",function(e){e.preventDefault();e.stopPropagation();selectFounderSpotlight();});}else{b.dataset.locationKey=d.key;b.setAttribute("aria-label","Open "+d.items.length+" reports from "+d.label);b.setAttribute("aria-controls","story-detail");b.setAttribute("aria-pressed",String(!selectedFounderSpotlight&&selectedId&&stories.some(function(s){return s.id===selectedId&&s.location&&s.location.key===d.key;})));b.title=d.label+" · "+d.items.length+" reports";b.textContent="•";}
if(!d.isFounder&&d.items.length>1){var n=document.createElement("span");n.className="marker-count";n.textContent=d.items.length;b.append(n);}
return b;
}).htmlElementVisibilityModifier(function(elem,isVisible){elem.style.opacity=isVisible?"1":"0";elem.style.pointerEvents=isVisible?"auto":"none";})
.width(el.clientWidth).height(el.clientHeight);
el.addEventListener("pointerdown",function(e){var target=e.target;var marker=target&&target.closest?target.closest(".marker-button"):null;if(marker)e.stopPropagation();},true);
el.addEventListener("click",function(e){var target=e.target;var marker=target&&target.closest?target.closest(".marker-button"):null;if(!marker)return;e.preventDefault();e.stopPropagation();if(marker.hasAttribute("data-founder-spotlight")){selectFounderSpotlight();return;}var group=locationGroups.find(function(g){return g.key===marker.dataset.locationKey;});activateLocation(group);},true);
globe.controls().autoRotate=true;globe.controls().autoRotateSpeed=.28;globe.controls().enableDamping=true;globe.controls().dampingFactor=.075;
globe.pointOfView({lat:12,lng:18,altitude:2.15},0);
window.addEventListener("resize",function(){globe.width(el.clientWidth).height(el.clientHeight);});
}
$("spin-toggle").addEventListener("click",function(){rotationPaused=!rotationPaused;globe.controls().autoRotate=!rotationPaused;this.textContent=rotationPaused?"Resume rotation":"Pause rotation";this.setAttribute("aria-pressed",String(rotationPaused));});
search.addEventListener("input",function(){searchTerm=this.value.trim().toLowerCase();renderList();});
initGlobe();loadFeed(true);window.setInterval(function(){if(!document.hidden)loadFeed(false);},REFRESH_MS);window.setInterval(function(){var now=Date.now(),isPreview=location.hostname.endsWith(".pages.dev")&&location.hostname!=="ironteal.pages.dev",active=(now>=Date.parse("2026-12-31T20:45:00Z")&&now<Date.parse("2027-01-01T21:00:00Z"))||isPreview;if(active!==founderMarkerLive&&stories.length)buildMarkers();},30000);window.setInterval(function(){if(!document.hidden)updateTicker();},8000);
document.addEventListener("visibilitychange",function(){if(!document.hidden)loadFeed(false);});
})();