(function () {
  var sb = RMS.init();
  var box = document.getElementById("payment-list");
  var status = document.getElementById("payment-list-status");
  if (!sb || !box || !status) return;

  function el(tag, value, cls) {
    var n = document.createElement(tag);
    if (value !== undefined && value !== null) n.textContent = value;
    if (cls) n.className = cls;
    return n;
  }
  function money(cents) {
    return "USD " + (Number(cents || 0) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  function render(rows) {
    box.textContent = "";
    if (!rows.length) {
      box.appendChild(el("p", "No payment references have been submitted yet.", "rh-empty muted"));
      return;
    }
    rows.forEach(function (row) {
      var card = el("article", null, "rh-card");
      var order = row.ad_orders || {};
      card.appendChild(el("span", row.status.toUpperCase() + " · " + money(row.amount_cents), "rh-status"));
      card.appendChild(el("h3", order.business || "Advertiser order"));
      card.appendChild(el("p", (order.package || "Campaign") + " · " + row.method.toUpperCase() + " · " + new Date(row.submitted_at).toLocaleString("en-GB"), "muted"));
      card.appendChild(el("p", "Transaction reference: " + row.transaction_reference));
      if (row.payer_phone) card.appendChild(el("p", "Payer phone: " + row.payer_phone));
      if (order.email) {
        var contact = el("p", null, "muted");
        var mail = el("a", order.email);
        mail.href = "mailto:" + order.email + "?subject=" + encodeURIComponent("IronTeal payment verification");
        contact.appendChild(mail);
        card.appendChild(contact);
      }
      if (row.admin_note) card.appendChild(el("p", "Review note: " + row.admin_note, "muted"));
      if (row.status === "pending") {
        var note = el("textarea");
        note.maxLength = 500;
        note.placeholder = "Optional private review note";
        note.setAttribute("aria-label", "Private payment review note");
        card.appendChild(note);
        var actions = el("div", null, "rh-actions");
        [["verified", "Verify payment"], ["rejected", "Reject reference"]].forEach(function (choice) {
          var button = el("button", choice[1], "btn-xs");
          button.type = "button";
          button.addEventListener("click", async function () {
            if (choice[0] === "verified" && !window.confirm("Confirm that this transaction appears in your M-Pesa or payment statement?")) return;
            button.disabled = true;
            var session = await RMS.session();
            var update = await sb.from("ad_payment_submissions").update({
              status: choice[0],
              admin_note: note.value.trim(),
              reviewed_at: new Date().toISOString(),
              reviewed_by: session && session.user ? session.user.id : null
            }).eq("id", row.id).eq("status", "pending");
            if (update.error) {
              status.textContent = "Could not review payment: " + update.error.message;
              button.disabled = false;
              return;
            }
            status.textContent = choice[0] === "verified"
              ? "Payment verified. Its linked campaign has been marked paid."
              : "Payment reference rejected. The campaign remains unpaid.";
            await load();
          });
          actions.appendChild(button);
        });
        card.appendChild(actions);
      }
      box.appendChild(card);
    });
  }
  async function load() {
    status.textContent = "Loading payment submissions…";
    var result = await sb.from("ad_payment_submissions")
      .select("id,order_id,method,transaction_reference,amount_cents,payer_phone,status,submitted_at,admin_note,ad_orders(business,email,package)")
      .order("submitted_at", { ascending: false })
      .limit(200);
    if (result.error) {
      status.textContent = /ad_payment_submissions|relation|schema/i.test(result.error.message || "")
        ? "Apply supabase/migration-38-advertiser-payment-verification.sql to enable payment verification."
        : "Could not load payment submissions: " + result.error.message;
      box.textContent = "";
      return;
    }
    render(result.data || []);
    status.textContent = (result.data || []).length + " payment submissions loaded.";
  }
  RMS.session().then(function (session) {
    if (!session) {
      status.textContent = "Admin sign-in required.";
      return;
    }
    load();
  }).catch(function () {
    status.textContent = "Could not verify the admin session.";
  });
  document.getElementById("refresh-payments").addEventListener("click", load);
})();
