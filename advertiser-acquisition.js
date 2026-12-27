(function () {
  "use strict";
  var sb = RMS.init();
  var root = document.getElementById("advertiser-acquisition");
  if (!sb || !root) return;

  var prospects = [], activities = [], orders = [], adminSession = null;
  var status = document.getElementById("aa-status");
  var list = document.getElementById("aa-prospects");
  var form = document.getElementById("aa-prospect-form");
  var search = document.getElementById("aa-search");
  var stageFilter = document.getElementById("aa-stage-filter");
  var segmentLabels = {
    technology_fintech: "Technology & fintech",
    business_professional: "Business & professional services",
    tourism_education_lifestyle: "Tourism, education & lifestyle"
  };
  var stages = ["identified","researching","contacted","replied","meeting","proposal","customer","lost","nurture"];
  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function field(parent, labelText, control) {
    var label = el("label", labelText);
    label.appendChild(control); parent.appendChild(label); return control;
  }
  function select(options, selected) {
    var s = el("select");
    options.forEach(function (o) {
      var v = typeof o === "string" ? o : o.value;
      var label = typeof o === "string" ? o.replace(/_/g," ") : o.label;
      var option = el("option", label); option.value = v; option.selected = v === selected; s.appendChild(option);
    });
    return s;
  }
  function input(type, value, max) {
    var n = el("input"); n.type = type; n.value = value || ""; if (max) n.maxLength = max; return n;
  }
  function money(cents) {
    return "USD " + (Number(cents || 0) / 100).toLocaleString("en-US", {minimumFractionDigits:0,maximumFractionDigits:2});
  }
  function orderFor(id) { return orders.find(function (o) { return o.id === id; }); }
  function segmentProgress() {
    var paid = prospects.filter(function (p) {
      var order = orderFor(p.converted_order_id);
      return p.stage === "customer" && order && ["paid","live","done"].indexOf(order.status) >= 0;
    });
    var allBusinesses = {};
    Object.keys(segmentLabels).forEach(function (key) {
      var businesses = {};
      paid.filter(function (p) { return p.target_segment === key; }).forEach(function (p) {
        var business = String(p.business_name || "").trim().toLowerCase();
        if (business) { businesses[business] = true; allBusinesses[business] = true; }
      });
      var node = document.getElementById("aa-progress-" + key);
      if (node) node.textContent = Object.keys(businesses).length + " / 1 paying advertiser";
    });
    var total = Object.keys(allBusinesses).length;
    document.getElementById("aa-progress-total").textContent = Math.min(total,3) + " / 3 first paying advertisers";
    var paidThisMonth = orders.filter(function (o) {
      if (!["paid","live","done"].includes(o.status) || !o.paid_at) return false;
      var d = new Date(o.paid_at), now = new Date();
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    });
    document.getElementById("aa-revenue-month").textContent = money(paidThisMonth.reduce(function (sum,o) { return sum + Number(o.amount_cents || 0); },0));
    document.getElementById("aa-revenue-paid").textContent = orders.filter(function (o) { return ["paid","live","done"].includes(o.status); }).length + " confirmed bookings";
    document.getElementById("aa-revenue-proposals").textContent = prospects.filter(function (p) { return p.stage === "proposal"; }).length + " proposals";
  }
  function activityCard(row) {
    var item = el("div", null, "aa-activity");
    item.appendChild(el("strong", (row.channel || "other").toUpperCase() + " · " + new Date(row.contacted_at).toLocaleDateString("en-GB")));
    if (row.subject) item.appendChild(el("p", row.subject));
    item.appendChild(el("p", row.summary));
    if (row.outcome) item.appendChild(el("p", "Outcome: " + row.outcome, "muted"));
    if (row.next_follow_up_at) item.appendChild(el("small", "Next follow-up: " + row.next_follow_up_at, "muted"));
    return item;
  }
  function renderProspects() {
    var q = search.value.trim().toLowerCase(), stage = stageFilter.value;
    var data = prospects.filter(function (p) {
      var hay = [p.business_name,p.contact_name,p.email,p.phone,p.source,p.notes,segmentLabels[p.target_segment]].join(" ").toLowerCase();
      return (!q || hay.indexOf(q) >= 0) && (stage === "all" || p.stage === stage);
    });
    document.getElementById("aa-record-count").textContent = data.length + " of " + prospects.length + " prospects";
    list.textContent = "";
    if (!data.length) { list.appendChild(el("p","No prospects yet. Add the first organisation you want to approach.","rh-empty muted")); return; }
    data.forEach(function (p) {
      var card = el("article",null,"rh-card");
      card.appendChild(el("span",p.priority.toUpperCase()+" PRIORITY · "+(segmentLabels[p.target_segment] || p.target_segment),"rh-status"));
      card.appendChild(el("h3",p.business_name));
      if (p.contact_name) card.appendChild(el("p",p.contact_name,"muted"));
      var contact = el("p",null,"muted");
      if (p.email) { var a=el("a",p.email); a.href="mailto:"+p.email; contact.appendChild(a); }
      if (p.phone) { if (p.email) contact.appendChild(document.createTextNode(" · ")); var tel=el("a",p.phone); tel.href="tel:"+p.phone.replace(/[^+\d]/g,""); contact.appendChild(tel); }
      if (p.website && /^https?:\/\//i.test(p.website)) { var w=el("a","Website"); w.href=p.website; w.target="_blank"; w.rel="noopener noreferrer"; if (contact.childNodes.length) contact.appendChild(document.createTextNode(" · ")); contact.appendChild(w); }
      card.appendChild(contact);
      if (p.source) card.appendChild(el("p","Source: "+p.source,"muted"));
      var stageSelect=select(stages,p.stage), segmentSelect=select(Object.keys(segmentLabels).map(function(k){return {value:k,label:segmentLabels[k]};}),p.target_segment);
      var orderSelect=select([{value:"",label:"No paid order linked"}].concat(orders.filter(function(o){return ["paid","live","done"].includes(o.status);}).map(function(o){return {value:o.id,label:o.business+" · "+o.package+" · "+money(o.amount_cents)};})),p.converted_order_id || "");
      var follow=input("date",p.next_follow_up_at || "");
      var expected=input("number",String(Number(p.expected_value_cents||0)/100)); expected.min="0"; expected.step="1";
      var note=el("textarea"); note.value=p.notes || ""; note.maxLength=3000; note.rows=2;
      field(card,"Pipeline stage",stageSelect);
      field(card,"Sponsor category",segmentSelect);
      field(card,"Paid booking (required for customer status)",orderSelect);
      field(card,"Next follow-up date",follow);
      field(card,"Expected value · USD",expected);
      field(card,"Private notes",note);
      var save=el("button","Save prospect","btn-xs"); save.type="button";
      save.addEventListener("click",async function(){
        if(stageSelect.value==="customer" && !orderSelect.value){status.textContent="Link a paid, live or completed booking before marking this prospect as a paying customer.";return;}
        var cents=Math.round(Number(expected.value||0)*100);
        if(!Number.isFinite(cents)||cents<0){status.textContent="Enter a valid expected value.";return;}
        save.disabled=true;
        var result=await sb.from("advertiser_prospects").update({
          stage:stageSelect.value,target_segment:segmentSelect.value,
          converted_order_id:orderSelect.value || null,
          next_follow_up_at:follow.value || null,
          expected_value_cents:cents,notes:note.value.trim(),updated_at:new Date().toISOString()
        }).eq("id",p.id);
        save.disabled=false;
        if(result.error){status.textContent="Could not update prospect: "+result.error.message;return;}
        status.textContent="Prospect updated."; await load();
      });
      var activityForm=el("form",null,"aa-activity-form");
      var channel=select(["email","phone","whatsapp","linkedin","meeting","other"],"email");
      var direction=select(["outbound","inbound"],"outbound");
      var subject=input("text","",160); subject.placeholder="Subject / conversation";
      var summary=el("textarea"); summary.rows=2; summary.maxLength=3000; summary.placeholder="What was discussed? Record factual notes, not sensitive personal information.";
      var outcome=input("text","",500); outcome.placeholder="Outcome / response";
      var next=input("date","");
      field(activityForm,"Channel",channel); field(activityForm,"Direction",direction); field(activityForm,"Subject",subject); field(activityForm,"Activity summary",summary); field(activityForm,"Outcome",outcome); field(activityForm,"Next follow-up",next);
      var log=el("button","Log outreach","btn-xs"); log.type="submit"; activityForm.appendChild(log);
      activityForm.addEventListener("submit",async function(e){
        e.preventDefault(); if(summary.value.trim().length<2){status.textContent="Add a short activity summary.";return;}
        log.disabled=true;
        var result=await sb.from("advertiser_outreach").insert({
          prospect_id:p.id,channel:channel.value,direction:direction.value,subject:subject.value.trim(),
          summary:summary.value.trim(),outcome:outcome.value.trim(),next_follow_up_at:next.value||null,
          created_by:adminSession&&adminSession.user?adminSession.user.id:null
        });
        log.disabled=false;
        if(result.error){status.textContent="Could not save outreach: "+result.error.message;return;}
        if(next.value) await sb.from("advertiser_prospects").update({next_follow_up_at:next.value,stage:p.stage==="identified"?"contacted":p.stage,updated_at:new Date().toISOString()}).eq("id",p.id);
        status.textContent="Outreach logged."; await load();
      });
      card.appendChild(el("div",null,"rh-actions")).appendChild(save);
      card.appendChild(el("h4","Outreach history"));
      activities.filter(function(a){return a.prospect_id===p.id;}).slice(0,5).forEach(function(a){card.appendChild(activityCard(a));});
      card.appendChild(activityForm);
      list.appendChild(card);
    });
  }
  async function load() {
    status.textContent="Loading private advertiser prospects and revenue reports…";
    var result=await Promise.all([
      sb.from("advertiser_prospects").select("*").order("updated_at",{ascending:false}).limit(500),
      sb.from("advertiser_outreach").select("*").order("contacted_at",{ascending:false}).limit(1000),
      sb.from("ad_orders").select("id,business,package,amount_cents,status,paid_at,created_at").order("created_at",{ascending:false}).limit(500)
    ]);
    var failed=result.find(function(r){return r.error;});
    if(failed){status.textContent=/advertiser_prospects|advertiser_outreach|relation|schema/i.test(failed.error.message||"")
      ?"Run supabase/migration-45-advertiser-acquisition.sql after migration 15 to enable prospecting."
      :"Could not load advertiser acquisition data: "+failed.error.message;return;}
    prospects=result[0].data||[]; activities=result[1].data||[]; orders=result[2].data||[];
    segmentProgress(); renderProspects();
    status.textContent="Advertiser Acquisition ready · "+prospects.length+" prospects · "+activities.length+" outreach records.";
  }
  form.addEventListener("submit",async function(e){
    e.preventDefault();
    var fd=new FormData(form);
    var business=String(fd.get("business_name")||"").trim();
    if(business.length<2){status.textContent="Enter a business or organisation name.";return;}
    var button=form.querySelector('button[type="submit"]'); button.disabled=true;
    var session=await RMS.session();
    var result=await sb.from("advertiser_prospects").insert({
      business_name:business,contact_name:String(fd.get("contact_name")||"").trim(),
      email:String(fd.get("email")||"").trim(),phone:String(fd.get("phone")||"").trim(),
      website:String(fd.get("website")||"").trim(),target_segment:String(fd.get("target_segment")||"technology_fintech"),
      stage:"identified",priority:String(fd.get("priority")||"normal"),
      source:String(fd.get("source")||"").trim(),expected_value_cents:Math.round(Number(fd.get("expected_value")||0)*100),
      currency:"USD",next_follow_up_at:String(fd.get("next_follow_up_at")||"")||null,
      notes:String(fd.get("notes")||"").trim(),created_by:adminSession&&adminSession.user?adminSession.user.id:null
    });
    button.disabled=false;
    if(result.error){status.textContent="Could not add prospect: "+result.error.message;return;}
    form.reset(); status.textContent="Prospect added."; await load();
  });
  search.addEventListener("input",renderProspects); stageFilter.addEventListener("change",renderProspects);
  RMS.session().then(function(session){
    adminSession = session;
    if(!session){status.textContent="Admin sign-in required.";return;}
    load();
  }).catch(function(){status.textContent="Could not verify the admin session.";});
})();
