// Live payment details saved from admin.html -> Payment settings.
// Reads the public site_settings row and updates window.DONATE (PayPal + M-Pesa).
// When the table is missing or unreachable the values from settings.js stay in place.
(function () {
  var DONATE = window.DONATE || (window.DONATE = {});
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function str(v) { return String(v == null ? "" : v).trim(); }

  function donateLink(email) {
    return "https://www.paypal.com/donate/?business=" + encodeURIComponent(email) +
      "&currency_code=USD&item_name=Support%20IronTeal";
  }

  function apply(row) {
    if (!row) return DONATE;
    var link = str(row.paypal_link);
    var email = str(row.paypal_email);
    if (/^https?:\/\//i.test(link)) DONATE.paypal = link;
    else if (EMAIL_RE.test(email)) DONATE.paypal = donateLink(email);
    else DONATE.paypal = "";
    DONATE.mpesa = {
      name: str(row.mpesa_name),
      phone: str(row.mpesa_phone),
      till: str(row.mpesa_till),
      paybill: str(row.mpesa_paybill),
      account: str(row.mpesa_account)
    };
    return DONATE;
  }

  function load() {
    return new Promise(function (resolve) {
      var sb = null;
      try {
        if (window.supabase && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
          sb = (typeof RMS !== "undefined" && RMS.init)
            ? RMS.init()
            : window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
        }
      } catch (e) { sb = null; }
      if (!sb) { resolve(DONATE); return; }
      sb.from("site_settings")
        .select("paypal_email,paypal_link,mpesa_name,mpesa_phone,mpesa_till,mpesa_paybill,mpesa_account")
        .eq("id", 1)
        .maybeSingle()
        .then(function (r) {
          if (!r.error && r.data) apply(r.data);
          resolve(DONATE);
        }, function () { resolve(DONATE); });
    });
  }

  var api = { apply: apply, load: load, ready: null };
  window.IronSettings = api;
  api.ready = load();
  window.dispatchEvent(new CustomEvent("ironteal:settings-ready"));
})();
