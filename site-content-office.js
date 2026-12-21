/* No-code editor for IronTeal public site details. */
(function(){
  var sb=window.RMS&&RMS.init(), form=document.getElementById("site-content-form");
  if(!form)return;
  var status=document.getElementById("site-content-status"), serviceBox=document.getElementById("site-services-fields");
  var keys=["x","linkedin","facebook","instagram","youtube","tiktok"];
  function say(s){status.textContent=s;}
  function put(name,value){if(form.elements[name])form.elements[name].value=value==null?"":value;}
  function servicesFields(rows){
    serviceBox.textContent="";
    for(var i=0;i<4;i++){
      var item=(rows&&rows[i])||{};
      var wrap=document.createElement("fieldset");wrap.className="storycard";wrap.style.margin="0 0 1rem";
      var legend=document.createElement("legend");legend.textContent="Service "+(i+1);wrap.appendChild(legend);
      [["title","Service title"],["text","Description"],["price","Displayed price (optional)"]].forEach(function(pair){
        var label=document.createElement("label");label.className="auth-field";label.textContent=pair[1];
        var input=pair[0]==="text"?document.createElement("textarea"):document.createElement("input");
        if(pair[0]==="text")input.rows=2;
        input.name="service_"+i+"_"+pair[0];input.maxLength=pair[0]==="text"?600:180;input.value=item[pair[0]]||"";
        label.appendChild(input);wrap.appendChild(label);
      });
      serviceBox.appendChild(wrap);
    }
  }
  function fill(row){
    row=row||{};
    ["contact_email","whatsapp","about_bio","press_card","education","languages","sponsor_name","sponsor_message","sponsor_link","advertise_intro"].forEach(function(k){put(k,row[k]||"");});
    var social=row.social||{};
    keys.forEach(function(k){put("social_"+k,social[k]||"");});
    servicesFields(Array.isArray(row.services)?row.services:[]);
  }
  async function load(){
    if(window.IronSettings&&IronSettings.ready)await IronSettings.ready;
    if(!sb){say("Supabase is not configured.");return;}
    say("Loading saved site details…");
    var r=await sb.from("site_content_settings").select("*").eq("id",1).maybeSingle();
    if(r.error){say(/site_content_settings|relation|schema/i.test(r.error.message||"")?"Apply supabase/migration-24-site-content-settings.sql to enable this editor.":"Could not load: "+r.error.message);return;}
    if(r.data)fill(r.data);
    else{
      var c=window.CONTACT||{},a=window.ABOUT||{},s=window.SOCIAL||{},sp=window.SPONSOR||{},ad=window.ADVERTISE||{};
      fill({contact_email:c.email,whatsapp:c.whatsapp,about_bio:a.bio,press_card:a.pressCard,education:a.education,languages:a.languages,services:window.SERVICES||[],social:s,sponsor_name:sp.name,sponsor_message:sp.message,sponsor_link:sp.link,advertise_intro:ad.intro});
      say("No saved profile yet. These are the current site defaults. Save to make this office the source of truth.");
      return;
    }
    say("Saved site details loaded.");
  }
  form.addEventListener("submit",async function(e){
    e.preventDefault();if(!sb){say("Supabase is not configured.");return;}
    var email=form.elements.contact_email.value.trim();
    if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){say("Enter a valid contact email.");return;}
    var services=[];
    for(var i=0;i<4;i++){var item={title:form.elements["service_"+i+"_title"].value.trim(),text:form.elements["service_"+i+"_text"].value.trim(),price:form.elements["service_"+i+"_price"].value.trim()};if(item.title||item.text||item.price)services.push(item);}
    var social={};keys.forEach(function(k){social[k]=form.elements["social_"+k].value.trim();});
    var payload={id:1,contact_email:email,whatsapp:form.elements.whatsapp.value.trim(),about_bio:form.elements.about_bio.value.trim(),press_card:form.elements.press_card.value.trim(),education:form.elements.education.value.trim(),languages:form.elements.languages.value.trim(),services:services,social:social,sponsor_name:form.elements.sponsor_name.value.trim(),sponsor_message:form.elements.sponsor_message.value.trim(),sponsor_link:form.elements.sponsor_link.value.trim(),advertise_intro:form.elements.advertise_intro.value.trim(),updated_at:new Date().toISOString()};
    var btn=document.getElementById("site-content-save");btn.disabled=true;say("Saving site details…");
    var r=await sb.from("site_content_settings").upsert(payload,{onConflict:"id"});btn.disabled=false;
    if(r.error){say("Could not save: "+r.error.message);return;}
    if(window.IronSettings&&IronSettings.applyContent)IronSettings.applyContent(payload);
    say("Saved. Public pages will now use these details when they load.");
  });
  document.getElementById("site-content-reload").addEventListener("click",load);
  RMS.session().then(function(s){if(!s){say("Sign in as the IronTeal administrator.");return;}load();});
})();
