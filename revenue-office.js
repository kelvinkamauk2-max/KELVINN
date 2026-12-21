/* IronTeal Revenue Office — admin-only package and rate management. */
(function () {
  var sb = window.RMS && RMS.init();
  var list = document.getElementById("revenue-packages");
  if (!list) return;
  var form = document.getElementById("revenue-package-form");
  var status = document.getElementById("revenue-status");
  var editingId = null;
  function node(tag, value, cls) {
    var n = document.createElement(tag);
    if (value != null) n.textContent = value;
    if (cls) n.className = cls;
    return n;
  }
  function money(cents, currency) {
    var n = (Number(cents || 0) / 100).toFixed(2);
    return currency + " " + n.replace(/\\.00$/, "");
  }
  function field(name) { return String(form.elements[name].value || "").trim(); }
  function message(s) { status.textContent = s; }
  function reset() {
    editingId = null;
    form.reset();
    form.elements.currency.value = "USD";
    form.elements.active.checked = true;
    form.querySelector("[type=submit]").textContent = "Add advertising package";
  }
  function edit(p) {
    editingId = p.id;
    ["code","title","description","currency","billing_label","sort_order"].forEach(function(k){form.elements[k].value=p[k] == null ? "" : p[k];});
    form.elements.amount.value = (Number(p.amount_cents || 0) / 100).toFixed(2);
    form.elements.active.checked = !!p.active;
    form.querySelector("[type=submit]").textContent = "Save package changes";
    message("Editing " + p.title);
    form.scrollIntoView({behavior:"smooth",block:"center"});
  }
  async function load() {
    if (!sb) { message("Supabase is not configured."); return; }
    var r = await sb.from("ad_packages").select("*").order("sort_order").order("title");
    if (r.error) { message(/ad_packages|relation|schema/i.test(r.error.message || "") ? "Apply supabase/migration-21-ad-packages.sql to enable the editable rate card." : "Could not load packages: " + r.error.message); return; }
    list.textContent = "";
    if (!r.data.length) list.appendChild(node("p","No packages yet. Add your first package above.","muted"));
    r.data.forEach(function(p) {
      var card=node("article",null,"storycard");
      var top=node("p",p.active ? "ACTIVE" : "HIDDEN","kicker");
      card.appendChild(top);
      card.appendChild(node("h3",p.title));
      card.appendChild(node("p",money(p.amount_cents,p.currency)+" · "+p.billing_label));
      card.appendChild(node("p",p.description,"muted"));
      card.appendChild(node("p","Code: "+p.code+" · Order: "+p.sort_order,"muted"));
      var actions=node("div");
      var e=node("button","Edit","btn-xs"); e.type="button"; e.addEventListener("click",function(){edit(p);});
      var toggle=node("button",p.active?"Hide from public rate card":"Publish package","btn-xs"); toggle.type="button";
      toggle.addEventListener("click",async function(){
        toggle.disabled=true;
        var u=await sb.from("ad_packages").update({active:!p.active,updated_at:new Date().toISOString()}).eq("id",p.id);
        if(u.error){toggle.disabled=false;message("Could not update: "+u.error.message);return;} load();
      });
      actions.append(e," ",toggle); card.appendChild(actions); list.appendChild(card);
    });
  }
  form.addEventListener("submit",async function(e){
    e.preventDefault();
    var code=field("code").toLowerCase().replace(/[^a-z0-9-]/g,"-");
    var title=field("title"), amount=Number(field("amount"));
    if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code)||!title||!Number.isFinite(amount)||amount<0){message("Enter a valid package code, title and non-negative price.");return;}
    var payload={code:code,title:title,description:field("description"),amount_cents:Math.round(amount*100),currency:field("currency"),billing_label:field("billing_label")||"per booking",active:form.elements.active.checked,sort_order:Math.max(0,parseInt(field("sort_order")||"100",10)),updated_at:new Date().toISOString()};
    var submit=form.querySelector("[type=submit]"); submit.disabled=true; message("Saving package…");
    var r=editingId?await sb.from("ad_packages").update(payload).eq("id",editingId):await sb.from("ad_packages").insert(payload);
    submit.disabled=false;
    if(r.error){message("Could not save package: "+r.error.message);return;}
    reset(); message("Package saved. The public advertising page will use this rate."); load();
  });
  document.getElementById("revenue-package-cancel").addEventListener("click",function(){reset();message("Ready for a new package.");});
  RMS.session().then(function(s){if(!s){message("Sign in as the IronTeal administrator.");return;} load();});
})();
