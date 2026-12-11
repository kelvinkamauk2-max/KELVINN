// Privacy-friendly reader analytics (GoatCounter). It sets no cookies and
// collects no personal data. It only loads after the reader accepts analytics
// in the cookie preference centre. To switch it on:
//   1. Create a free site at https://www.goatcounter.com (pick a code, e.g. "ironteal").
//   2. Paste that code below and push.
// Leave the code empty to keep analytics off no matter what.
var GOATCOUNTER_CODE = "";
(function () {
  var code = String(GOATCOUNTER_CODE || "").replace(/[^a-z0-9-]/gi, "");
  if (!code) return;
  var loaded = false;

  function allowed() {
    try {
      var s = JSON.parse(localStorage.getItem("ironteal-consent") || "null");
      return !!(s && s.v === 1 && s.analytics);
    } catch (e) {
      return false;
    }
  }

  function load() {
    if (loaded || !allowed()) return;
    loaded = true;
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://" + code + ".goatcounter.com/count.js";
    s.setAttribute("data-goatcounter", "https://" + code + ".goatcounter.com/count");
    document.head.appendChild(s);
  }

  window.addEventListener("ironteal-consent", function (e) {
    if (e.detail && e.detail.analytics) load();
  });
  load();
})();
