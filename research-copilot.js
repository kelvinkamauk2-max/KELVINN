(function(){
  "use strict";
  var api = String(window.IRONTEAL_INTELLIGENCE_API || "").replace(/\/+$/, "");
  var form = document.getElementById("research-form");
  var queryEl = document.getElementById("research-query");
  var statusEl = document.getElementById("research-status");
  var resultsEl = document.getElementById("source-results");
  var countEl = document.getElementById("source-count");
  var discoverButton = document.getElementById("discover-button");
  var compareButton = document.getElementById("compare-button");
  var compareStatus = document.getElementById("compare-status");
  var compareEl = document.getElementById("comparison-results");
  var session = null;
  var found = [];

  function status(message){statusEl.textContent=message;}
  function empty(target,message){var p=document.createElement("p");p.className="rc-empty";p.textContent=message;target.replaceChildren(p);}
  function make(tag,className,text){var el=document.createElement(tag);if(className)el.className=className;if(text!==undefined)el.textContent=text;return el;}
  function authHeaders(){return {"Authorization":"Bearer "+session.access_token,"Content-Type":"application/json"};}
  var languageInputs=Array.from(form.querySelectorAll('input[name="language"]'));
  function selectedLanguages(){return languageInputs.filter(function(x){return x.checked;}).map(function(x){return x.value;});}
  function updateLanguageLimit(){
    var selected=selectedLanguages();
    languageInputs.forEach(function(input){input.disabled=!input.checked&&selected.length>=5;});
    var note=document.getElementById("language-limit-note");
    if(note)note.textContent=selected.length>=5?"Five-language limit reached. Uncheck a language to choose another.":"Select up to five languages per search.";
  }
  function updateCompareLimit(){
    var boxes=Array.from(resultsEl.querySelectorAll(".rc-select-source"));
    var selected=boxes.filter(function(x){return x.checked;}).length;
    boxes.forEach(function(input){input.disabled=!input.checked&&selected>=12;});
    compareButton.disabled=selected<2;
    if(selected>=12)compareStatus.textContent="Comparison is limited to 12 sources at a time.";
  }

  function renderSources(sources){
    found=sources||[];
    resultsEl.replaceChildren();
    countEl.textContent=found.length+" source"+(found.length===1?"":"s");
    if(!found.length){empty(resultsEl,"No source leads were returned for this query. Try another phrase or language.");compareButton.disabled=true;return;}
    found.forEach(function(source,index){
      var article=make("article","rc-source");
      var check=document.createElement("input");check.type="checkbox";check.className="rc-select-source";check.value=String(index);check.setAttribute("aria-label","Select "+source.title+" for comparison");
      var body=make("div","");
      var title=make("h3","");
      var link=make("a","",source.title);link.href=source.url;link.target="_blank";link.rel="noopener noreferrer";title.appendChild(link);
      var meta=make("p","rc-source-meta",[source.publisher,source.language.toUpperCase(),source.published_at||"Date unavailable"].join(" · "));
      var snippet=make("p","",source.snippet||"No publisher excerpt supplied.");
      body.append(title,meta,snippet);article.append(check,body);resultsEl.appendChild(article);
    });
    compareButton.disabled=true;
    compareStatus.textContent="";
    resultsEl.querySelectorAll(".rc-select-source").forEach(function(check){check.addEventListener("change",function(){
      var selected=resultsEl.querySelectorAll(".rc-select-source:checked").length;
      if(selected>12){check.checked=false;compareStatus.textContent="Select no more than 12 sources for one comparison.";}
      updateCompareLimit();
    });});
  }

  async function boot(){
    if(!window.RMS){status("Newsroom account service is unavailable.");return;}
    var sb=RMS.init();
    if(!sb){status("Supabase is not configured. No research request was sent.");return;}
    try{
      session=await RMS.requireUser();
      if(!session)return;
      var profile=await RMS.profile(session.user.id);
      if(!profile||["editor","admin"].indexOf(profile.role)<0||profile.account_status!=="approved"){
        status("Access denied. This workspace is restricted to approved editors and admins.");form.querySelectorAll("button").forEach(function(b){b.disabled=true;});return;
      }
      if(!api){status("Your editor access is confirmed. The isolated Research API has not been deployed or configured yet; no query has been sent.");return;}
      var response=await fetch(api+"/v1/me",{headers:authHeaders()});
      if(!response.ok){status(response.status===403?"The research API denied your editor permissions.":"The research API is not ready; no query was sent.");return;}
      var identity=await response.json();
      var capabilityResponse=await fetch(api+"/v1/capabilities");
      if(!capabilityResponse.ok){status("Your editor access is confirmed, but the research service status could not be checked.");return;}
      var capabilityPayload=await capabilityResponse.json();
      if(!capabilityPayload.service_enabled){
        status("Your editor access is confirmed. The isolated Research API is currently disabled; no research request can be sent.");
        return;
      }
      if(!capabilityPayload.capabilities||capabilityPayload.capabilities.source_discovery.status!=="available"){
        status("Your editor access is confirmed, but source discovery is not enabled on this service.");
        return;
      }
      status("Signed in as "+identity.role+". Source discovery is ready; AI synthesis remains disabled pending provider evaluation.");
      discoverButton.disabled=false;
    }catch(error){status("Could not confirm editorial access. Please sign in again.");}
  }

  form.addEventListener("submit",async function(event){
    event.preventDefault();
    if(!api||!session){status("The isolated Research API is not connected. No query was sent.");return;}
    var languages=selectedLanguages();
    if(!languages.length){status("Choose at least one search language.");return;}
    discoverButton.disabled=true;status("Searching approved language feeds…");
    try{
      var response=await fetch(api+"/v1/research/discover",{method:"POST",headers:authHeaders(),body:JSON.stringify({query:queryEl.value.trim(),languages:languages,limit_per_language:8})});
      var payload=await response.json();
      if(!response.ok)throw new Error(payload.detail||"Source discovery failed.");
      renderSources(payload.sources||[]);
      status(payload.notice||"Source leads loaded. Review original publications.");
      if(payload.errors&&payload.errors.length)status(statusEl.textContent+" Some language feeds were unavailable.");
    }catch(error){status(error.message||"Source discovery failed. Try again.");}
    finally{discoverButton.disabled=false;}
  });

  compareButton.addEventListener("click",async function(){
    var chosen=Array.from(resultsEl.querySelectorAll(".rc-select-source:checked")).map(function(input){return found[Number(input.value)];}).filter(Boolean);
    if(chosen.length<2||!api||!session)return;
    compareButton.disabled=true;compareStatus.textContent="Comparing submitted source wording…";
    var evidence=chosen.map(function(source){return {title:source.title,publisher:source.publisher,url:source.url,excerpt:source.snippet||"",review_status:"unreviewed"};});
    try{
      var response=await fetch(api+"/v1/evidence/compare",{method:"POST",headers:authHeaders(),body:JSON.stringify({evidence:evidence})});
      var payload=await response.json();if(!response.ok)throw new Error(payload.detail||"Evidence comparison failed.");
      compareEl.replaceChildren();
      (payload.comparisons||[]).forEach(function(pair){
        var card=make("article","rc-comparison");
        card.appendChild(make("h3", "", pair.first_title+" ↔ "+pair.second_title));
        card.appendChild(make("p","", "Text overlap: "+Math.round(pair.textual_overlap*100)+"%"));
        card.appendChild(make("p","", "Shared terms: "+(pair.shared_terms||[]).join(", ")));
        card.appendChild(make("p","", "Only in first: "+(pair.first_only_terms||[]).join(", ")));
        card.appendChild(make("p","", "Only in second: "+(pair.second_only_terms||[]).join(", ")));
        compareEl.appendChild(card);
      });
      compareStatus.textContent=payload.notice||"Comparison ready. Editorial review required.";
    }catch(error){compareStatus.textContent=error.message||"Comparison failed.";}
    finally{updateCompareLimit();}
  });

  languageInputs.forEach(function(input){input.addEventListener("change",updateLanguageLimit);});
  updateLanguageLimit();
  discoverButton.disabled=true;
  boot();
})();
