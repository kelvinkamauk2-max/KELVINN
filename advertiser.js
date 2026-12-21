(function () {
  var box = document.getElementById("orders");
  var error = document.getElementById("portal-error");
  var sb = RMS.init();
  if (!sb) {
    box.textContent = "Advertiser accounts are temporarily unavailable. Please contact IronTeal.";
    return;
  }

  function money(cents) {
    return "USD " + (Number(cents || 0) / 100).toFixed(2);
  }
  function node(tag, value, cls) {
    var el = document.createElement(tag);
    if (value != null) el.textContent = value;
    if (cls) el.className = cls;
    return el;
  }
  function date(value) {
    if (!value) return "Not scheduled";
    var d = new Date(value + (String(value).length === 10 ? "T00:00:00" : ""));
    return isNaN(d.getTime()) ? "Not scheduled" : d.toLocaleDateString("en-GB", {day:"numeric",month:"short",year:"numeric"});
  }
  function render(rows) {
    document.getElementById("total").textContent = String(rows.length);
    document.getElementById("pending").textContent = String(rows.filter(function (x) { return ["new","quoted"].indexOf(x.status) !== -1; }).length);
    document.getElementById("live").textContent = String(rows.filter(function (x) { return x.status === "live"; }).length);
    box.textContent = "";
    if (!rows.length) {
      box.appendChild(node("p", "No account-linked bookings yet. Choose an advertising package to create your first booking.", "muted"));
      return;
    }
    rows.forEach(function (o) {
      var card = node("article", null, "order-card");
      var top = node("div", null, "order-top");
      top.appendChild(node("span", o.package, "kicker"));
      top.appendChild(node("span", o.status, "state " + o.status));
      card.appendChild(top);
      card.appendChild(node("h3", o.business));
      card.appendChild(node("p", money(o.amount_cents, o.currency) + " · Requested " + date(o.created_at) + " · Preferred start " + date(o.start_date), "muted"));
      if (o.message) card.appendChild(node("p", o.message));
      if (o.status === "new") card.appendChild(node("p", "Your request has been received and is awaiting review.", "portal-note"));
      else if (o.status === "quoted") card.appendChild(node("p", "IronTeal has prepared a quote. Check your email for the next steps.", "portal-note"));
      else if (o.status === "paid") card.appendChild(node("p", "Payment has been recorded by IronTeal. Your placement is being prepared.", "portal-note"));
      else if (o.status === "live") card.appendChild(node("p", "Your placement is live.", "portal-note"));
      else if (o.status === "done") card.appendChild(node("p", "This campaign has ended.", "portal-note"));
      else if (o.status === "cancelled") card.appendChild(node("p", "This booking was cancelled. Contact IronTeal if you need help.", "portal-note"));
      box.appendChild(card);
    });
  }

  sb.auth.getSession().then(async function (result) {
    var session = result.data && result.data.session;
    if (!session) {
      var next = "advertiser.html";
      location.replace("login.html?next=" + encodeURIComponent(next));
      return;
    }
    var user = session.user;
    document.getElementById("welcome").textContent = "Signed in as " + (user.email || "your IronTeal account");
    var r = await sb.from("ad_orders")
      .select("id,business,package,amount_cents,currency,start_date,message,status,created_at")
      .eq("user_id", user.id)
      .order("created_at", {ascending:false})
      .limit(100);
    if (r.error) {
      box.textContent = "Your booking history could not be loaded. If this is a new setup, ask the IronTeal administrator to apply migration 20.";
      error.textContent = "Account history unavailable: " + r.error.message;
      return;
    }
    render(r.data || []);
  }).catch(function () {
    box.textContent = "Could not connect to your advertiser account. Please refresh and try again.";
  });
})();
