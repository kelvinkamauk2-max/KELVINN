(function () {
  var sb = window.RMS && RMS.init ? RMS.init() : null;
  var statusEl = document.getElementById("nl-status");
  var editionsEl = document.getElementById("nl-editions");
  var editionSelect = document.getElementById("nl-booking-edition");
  var orderSelect = document.getElementById("nl-booking-order");
  if (!sb || !statusEl || !editionsEl) return;

  var editions = [];
  var sponsorships = [];
  var paidOrders = [];

  function el(tag, value, cls) {
    var n = document.createElement(tag);
    if (value !== undefined && value !== null) n.textContent = value;
    if (cls) n.className = cls;
    return n;
  }
  function field(card, labelText, value, type, maxLength) {
    var label = el("label", labelText);
    var input = el(type === "textarea" ? "textarea" : "input");
    if (type !== "textarea") input.type = type || "text";
    if (maxLength) input.maxLength = maxLength;
    input.value = value || "";
    label.appendChild(input);
    card.appendChild(label);
    return input;
  }
  function selectField(card, labelText, value, options) {
    var label = el("label", labelText);
    var select = el("select");
    options.forEach(function (item) {
      var opt = el("option", item.label);
      opt.value = item.value;
      opt.selected = item.value === value;
      select.appendChild(opt);
    });
    label.appendChild(select);
    card.appendChild(label);
    return select;
  }
  function button(text, handler) {
    var b = el("button", text, "btn-xs");
    b.type = "button";
    b.addEventListener("click", handler);
    return b;
  }
  function localDate() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function notify(message) { statusEl.textContent = message; }
  function setKpis() {
    var today = localDate();
    var upcoming = editions.filter(function (e) { return e.edition_date >= today && e.status !== "cancelled" && e.status !== "sent"; });
    var active = sponsorships.filter(function (s) { return s.status !== "cancelled"; });
    var booked = active.filter(function (s) { return ["confirmed", "creative_received", "ready", "published"].indexOf(s.status) >= 0; });
    document.getElementById("nl-kpi-upcoming").textContent = String(upcoming.length);
    document.getElementById("nl-kpi-available").textContent = String(Math.max(0, upcoming.length * 3 - active.filter(function (s) {
      return upcoming.some(function (e) { return e.id === s.edition_id; });
    }).length));
    document.getElementById("nl-kpi-booked").textContent = String(booked.length);
  }
  function fillSelectors() {
    editionSelect.textContent = "";
    editionSelect.appendChild(new Option("Choose an edition", ""));
    editions.filter(function (e) { return e.status !== "sent" && e.status !== "cancelled"; })
      .forEach(function (e) { editionSelect.appendChild(new Option(e.edition_date + " · " + e.title, e.id)); });
    orderSelect.textContent = "";
    orderSelect.appendChild(new Option("Choose a paid newsletter booking", ""));
    paidOrders.forEach(function (o) {
      var label = o.business + " · " + o.package + " · USD " + (Number(o.amount_cents || 0) / 100).toFixed(2);
      orderSelect.appendChild(new Option(label, o.id));
    });
    if (!paidOrders.length) orderSelect.appendChild(new Option("No paid newsletter bookings available", ""));
  }
  function renderEdition(edition) {
    var card = el("article", null, "rh-card");
    var active = sponsorships.filter(function (s) { return s.edition_id === edition.id && s.status !== "cancelled"; });
    var head = el("div", null, "section-foot");
    head.appendChild(el("h3", edition.edition_date + " · " + edition.title));
    head.appendChild(el("span", edition.status.toUpperCase(), "rh-status"));
    card.appendChild(head);
    var title = field(card, "Edition title", edition.title, "text", 160);
    var date = field(card, "Edition date", edition.edition_date, "date");
    var subject = field(card, "Email subject", edition.subject, "text", 180);
    var preview = field(card, "Preview text", edition.preview_text, "text", 240);
    var state = selectField(card, "Edition status", edition.status, [
      {value:"draft",label:"Draft"},{value:"scheduled",label:"Scheduled"},{value:"sent",label:"Sent"},{value:"cancelled",label:"Cancelled"}
    ]);
    var note = field(card, "Private edition note", edition.admin_note, "textarea", 1000);
    var save = button("Save edition", async function () {
      save.disabled = true;
      var patch = {title:title.value.trim(),edition_date:date.value,subject:subject.value.trim(),preview_text:preview.value.trim(),status:state.value,admin_note:note.value.trim()};
      if (state.value === "scheduled" && !edition.scheduled_at) patch.scheduled_at = new Date(date.value + "T06:30:00+03:00").toISOString();
      if (state.value === "sent") patch.sent_at = edition.sent_at || new Date().toISOString();
      if (state.value !== "sent") patch.sent_at = null;
      var result = await sb.from("newsletter_editions").update(patch).eq("id", edition.id);
      save.disabled = false;
      if (result.error) { notify("Could not save edition: " + result.error.message); return; }
      notify("Edition saved.");
      await load();
    });
    card.appendChild(el("div", null, "rh-actions")).appendChild(save);
    card.appendChild(el("h4", "Sponsor inventory · " + active.length + " of 3 positions reserved"));
    for (var slot = 1; slot <= 3; slot++) {
      var booking = active.find(function (s) { return Number(s.slot_position) === slot; });
      var slotCard = el("div", null, "rh-card");
      slotCard.style.marginTop = ".65rem";
      slotCard.appendChild(el("strong", "Position " + slot + (slot === 1 ? " · Top" : slot === 2 ? " · Middle" : " · Bottom")));
      if (!booking) {
        slotCard.appendChild(el("p", "Available", "muted"));
      } else {
        slotCard.appendChild(el("p", booking.sponsor_name + " · " + booking.status.toUpperCase(), "muted"));
        slotCard.appendChild(el("p", booking.headline || "Headline pending"));
        slotCard.appendChild(el("p", booking.copy_text || "Sponsor copy pending", "muted"));
        if (booking.target_url) {
          var link = el("a", booking.target_url);
          link.href = booking.target_url; link.target = "_blank"; link.rel = "noopener noreferrer";
          slotCard.appendChild(link);
        }
        var bStatus = selectField(slotCard, "Delivery status", booking.status, [
          {value:"reserved",label:"Reserved"},{value:"confirmed",label:"Confirmed"},{value:"creative_received",label:"Creative received"},{value:"ready",label:"Ready for newsletter"},{value:"published",label:"Published / delivered"},{value:"cancelled",label:"Cancelled"}
        ]);
        var bHeadline = field(slotCard, "Sponsor headline", booking.headline, "text", 160);
        var bCopy = field(slotCard, "Sponsor copy", booking.copy_text, "textarea", 500);
        var bUrl = field(slotCard, "Destination URL", booking.target_url, "url", 500);
        var bNote = field(slotCard, "Private booking note", booking.admin_note, "textarea", 1000);
        slotCard.appendChild(button("Save sponsor booking", async function (row, controls, btn) {
          btn.disabled = true;
          var url = controls.url.value.trim();
          if (url && !/^https?:\/\//i.test(url)) { notify("Sponsor URL must start with http:// or https://."); btn.disabled = false; return; }
          var result = await sb.from("newsletter_sponsorships").update({
            status: controls.status.value, headline: controls.headline.value.trim(),
            copy_text: controls.copy.value.trim(), target_url: url, admin_note: controls.note.value.trim()
          }).eq("id", row.id);
          btn.disabled = false;
          if (result.error) { notify("Could not save sponsor booking: " + result.error.message); return; }
          notify("Sponsor booking updated.");
          await load();
        }.bind(null, booking, {status:bStatus,headline:bHeadline,copy:bCopy,url:bUrl,note:bNote})));
      }
      card.appendChild(slotCard);
    }
    return card;
  }
  function render() {
    editionsEl.textContent = "";
    if (!editions.length) {
      editionsEl.appendChild(el("p", "No newsletter editions yet. Create the first edition above.", "rh-empty muted"));
      return;
    }
    editions.forEach(function (e) { editionsEl.appendChild(renderEdition(e)); });
  }
  async function load() {
    notify("Loading newsletter editions, sponsor inventory and paid bookings…");
    var results = await Promise.all([
      sb.from("newsletter_editions").select("*").order("edition_date", {ascending:false}).limit(180),
      sb.from("newsletter_sponsorships").select("*").order("created_at", {ascending:false}).limit(500),
      sb.from("ad_orders").select("id,business,package,amount_cents,status").ilike("package","%newsletter%").in("status",["paid","live","done"]).order("created_at",{ascending:false}).limit(300)
    ]);
    for (var i=0;i<results.length;i++) {
      if (results[i].error) {
        notify(/newsletter_editions|newsletter_sponsorships|relation|schema/i.test(results[i].error.message || "")
          ? "Apply supabase/migration-39-newsletter-sponsorship-manager.sql to enable newsletter inventory."
          : "Could not load newsletter data: " + results[i].error.message);
        return;
      }
    }
    editions = results[0].data || [];
    sponsorships = results[1].data || [];
    paidOrders = results[2].data || [];
    setKpis(); fillSelectors(); render();
    notify("Newsletter manager ready · " + editions.length + " editions · " + paidOrders.length + " paid newsletter bookings available.");
  }

  document.getElementById("nl-edition-form").addEventListener("submit", async function (event) {
    event.preventDefault();
    var date = document.getElementById("nl-edition-date").value;
    var title = document.getElementById("nl-edition-title").value.trim();
    var btn = event.currentTarget.querySelector('button[type="submit"]');
    if (!date || title.length < 3) { notify("Add an edition date and a title of at least three characters."); return; }
    btn.disabled = true;
    var result = await sb.from("newsletter_editions").insert({
      edition_date:date,title:title,
      subject:document.getElementById("nl-edition-subject").value.trim(),
      preview_text:document.getElementById("nl-edition-preview").value.trim(),
      status:"draft"
    });
    btn.disabled = false;
    if (result.error) { notify("Could not create edition: " + result.error.message); return; }
    event.currentTarget.reset();
    notify("Newsletter edition created.");
    await load();
  });

  document.getElementById("nl-booking-form").addEventListener("submit", async function (event) {
    event.preventDefault();
    var editionId = editionSelect.value, orderId = orderSelect.value;
    var sponsor = document.getElementById("nl-sponsor-name").value.trim();
    var slot = Number(document.getElementById("nl-booking-slot").value);
    var url = document.getElementById("nl-sponsor-url").value.trim();
    var btn = event.currentTarget.querySelector('button[type="submit"]');
    if (!editionId || !orderId || sponsor.length < 2) { notify("Choose an edition, paid booking and sponsor name."); return; }
    if (url && !/^https?:\/\//i.test(url)) { notify("Sponsor URL must start with http:// or https://."); return; }
    if (sponsorships.some(function (s) { return s.edition_id === editionId && Number(s.slot_position) === slot && s.status !== "cancelled"; })) {
      notify("That sponsor position is already reserved. Choose another position or edition."); return;
    }
    btn.disabled = true;
    var result = await sb.from("newsletter_sponsorships").insert({
      edition_id:editionId,order_id:orderId,slot_position:slot,sponsor_name:sponsor,
      headline:document.getElementById("nl-sponsor-headline").value.trim(),
      copy_text:document.getElementById("nl-sponsor-copy").value.trim(),
      target_url:url,status:"reserved"
    });
    btn.disabled = false;
    if (result.error) { notify("Could not reserve this slot: " + result.error.message); return; }
    event.currentTarget.reset();
    notify("Sponsor slot reserved.");
    await load();
  });

  document.getElementById("refresh-newsletter").addEventListener("click", load);
  RMS.session().then(function (session) {
    if (!session) { notify("Admin sign-in required."); return; }
    load();
  }).catch(function () { notify("Could not verify the admin session."); });
})();