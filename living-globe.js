(() => {
  "use strict";
  const stories = [
    {id:"ke-01",region:"Africa",country:"Kenya",city:"Nairobi",lat:-1.2864,lng:36.8172,hour:3,title:"Cities rethink how public transport can grow",summary:"A demonstration report exploring how rapidly growing cities balance affordable mobility, cleaner transport and reliable connections between neighbourhoods.",source:"Illustrative East Africa Desk",category:"Urban development"},
    {id:"za-02",region:"Africa",country:"South Africa",city:"Cape Town",lat:-33.9249,lng:18.4241,hour:7,title:"Coastal communities map a changing shoreline",summary:"A sample feature about coastal planning, local knowledge and the importance of long-term environmental monitoring.",source:"Illustrative Climate Desk",category:"Environment"},
    {id:"ng-03",region:"Africa",country:"Nigeria",city:"Lagos",lat:6.5244,lng:3.3792,hour:10,title:"Creative businesses build new routes to market",summary:"A fictional newsroom scenario following independent creative businesses and the digital tools helping them reach wider audiences.",source:"Illustrative Business Desk",category:"Business"},
    {id:"fr-04",region:"Europe",country:"France",city:"Paris",lat:48.8566,lng:2.3522,hour:13,title:"European cities test quieter urban streets",summary:"A demonstration story about pedestrian zones, public space and how cities measure the effects of street redesign.",source:"Illustrative Europe Desk",category:"Cities"},
    {id:"in-05",region:"Asia",country:"India",city:"Mumbai",lat:19.076,lng:72.8777,hour:17,title:"Local innovators explore cleaner energy storage",summary:"A sample report on community-scale energy storage, innovation and the challenges of making new technology accessible.",source:"Illustrative Asia Desk",category:"Technology"},
    {id:"jp-06",region:"Asia",country:"Japan",city:"Tokyo",lat:35.6762,lng:139.6503,hour:21,title:"Researchers rethink resilient city design",summary:"An illustrative feature on resilient infrastructure, public research and lessons cities can share when preparing for disruption.",source:"Illustrative World Desk",category:"Research"}
  ];
  const $ = id => document.getElementById(id);
  let selected = stories[0], filter = "all", maxHour = 24, globe = null, autoRotate = true;
  const visibleStories = () => stories.filter(s => (filter === "all" || s.region === filter) && s.hour <= maxHour);
  function renderList() {
    const list = $("story-list"), items = visibleStories();
    $("story-count").textContent = items.length + " SAMPLES";
    list.innerHTML = "";
    if (!items.length) { list.innerHTML = '<p class="lg-empty">No sample reports at this point in the timeline.</p>'; return; }
    items.forEach((s,i) => {
      const b = document.createElement("button"); b.type="button"; b.className="lg-story"+(selected?.id===s.id?" selected":"");
      b.innerHTML = '<span class="num">'+String(i+1).padStart(2,"0")+'</span><span><strong></strong><small></small></span>';
      b.querySelector("strong").textContent=s.title;
      b.querySelector("small").textContent=s.city+", "+s.country+" · "+String(s.hour).padStart(2,"0")+":00 · "+s.category;
      b.addEventListener("click",()=>selectStory(s,true)); list.appendChild(b);
    });
  }
  function renderChecks() {
    const checks=[...document.querySelectorAll(".fact-check")], done=checks.filter(x=>x.checked).length;
    $("check-progress").textContent=done+" / "+checks.length;
  }
  function selectStory(s,fly) {
    selected=s;
    $("detail-title").textContent=s.title; $("detail-summary").textContent=s.summary;
    $("detail-place").textContent=s.city+", "+s.country; $("detail-time").textContent=String(s.hour).padStart(2,"0")+":00 sample timeline";
    $("detail-source").textContent=s.source;
    $("focus-title").textContent=s.title; $("focus-summary").textContent=s.summary;
    $("focus-meta").textContent=s.city+", "+s.country+" · "+s.category+" · "+String(s.hour).padStart(2,"0")+":00";
    document.querySelectorAll(".fact-check").forEach(x=>x.checked=false); renderChecks(); renderList();
    if(fly && globe) globe.pointOfView({lat:s.lat,lng:s.lng,altitude:1.65},900);
  }
  function initGlobe() {
    const host=$("globe");
    if(typeof window.Globe!=="function"){host.innerHTML='<p class="lg-empty">The 3D globe could not load. You can still explore the sample stories in the list.</p>';return;}
    try {
      globe=Globe({animateIn:true, waitForGlobeReady:true})(host)
        .globeImageUrl("https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg")
        .bumpImageUrl("https://unpkg.com/three-globe/example/img/earth-topology.png")
        .backgroundColor("rgba(0,0,0,0)")
        .showAtmosphere(true).atmosphereColor("#2dd4bf").atmosphereAltitude(.16)
        .pointsData(stories).pointLat(d=>d.lat).pointLng(d=>d.lng).pointAltitude(d => selected && selected.id === d.id ? .16 : .08)
        .pointRadius(d => selected && selected.id === d.id ? .34 : .22).pointColor(d=>selected?.id===d.id?"#ffffff":"#2dd4bf")
        .pointResolution(20).pointsMerge(false).onPointClick(d=>selectStory(d,true))
        .pointLabel(d=>'<div style="background:#061b19;border:1px solid #2dd4bf;padding:8px 10px;border-radius:7px;color:#eafffb;font:12px Public Sans,sans-serif">'+d.city+' · SAMPLE STORY</div>');
      globe.controls().autoRotate=true; globe.controls().autoRotateSpeed=.35; globe.controls().enableDamping=true; globe.controls().dampingFactor=.08;
      globe.pointOfView({lat:12,lng:24,altitude:2.35},0);
      const loading=host.querySelector(".lg-loading"); if(loading) loading.remove();
      window.addEventListener("resize",()=>globe&&globe.width(host.clientWidth).height(host.clientHeight));
      $("auto-rotate").addEventListener("click",()=>{autoRotate=!autoRotate;globe.controls().autoRotate=autoRotate;$("auto-rotate").textContent=autoRotate?"Ⅱ Pause rotation":"▶ Resume rotation";$("auto-rotate").classList.toggle("active",autoRotate);$("auto-rotate").setAttribute("aria-pressed",String(autoRotate));});
      $("reset-view").addEventListener("click",()=>globe.pointOfView({lat:12,lng:24,altitude:2.35},900));
    } catch(e) { host.innerHTML='<p class="lg-empty">The 3D globe is unavailable in this browser. Use the story list to explore the sample locations.</p>'; }
  }
  document.querySelectorAll(".filter").forEach(b=>b.addEventListener("click",()=>{filter=b.dataset.filter;document.querySelectorAll(".filter").forEach(x=>x.classList.toggle("active",x===b));renderList();if(globe)globe.pointsData(visibleStories());}));
  $("timeline").addEventListener("input",e=>{maxHour=Number(e.target.value);$("timeline-time").textContent=maxHour===24?"All sample updates":"Through "+String(maxHour).padStart(2,"0")+":00";renderList();if(globe)globe.pointsData(visibleStories());if(selected&&!visibleStories().some(s=>s.id===selected.id)){const next=visibleStories()[0];if(next)selectStory(next,false);}});
  document.querySelectorAll(".fact-check").forEach(x=>x.addEventListener("change",renderChecks));
  function enterFocus(){ $("focus-overlay").hidden=false;document.body.classList.add("focus-active");$("focus-toggle").setAttribute("aria-pressed","true");$("exit-focus").focus(); }
  function exitFocus(){ $("focus-overlay").hidden=true;document.body.classList.remove("focus-active");$("focus-toggle").setAttribute("aria-pressed","false");$("focus-toggle").focus(); }
  $("focus-toggle").addEventListener("click",enterFocus);$("exit-focus").addEventListener("click",exitFocus);
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("focus-overlay").hidden)exitFocus();});
  renderList();selectStory(selected,false);initGlobe();
})();