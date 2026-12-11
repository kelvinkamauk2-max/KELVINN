// Privacy-friendly reader analytics (GoatCounter). It sets no cookies and
// collects no personal data. To switch it on:
//   1. Create a free site at https://www.goatcounter.com (pick a code, e.g. "ironteal").
//   2. Paste that code below and push.
// Leave the code empty to keep analytics off.
var GOATCOUNTER_CODE = "";
(function () {
  var code = String(GOATCOUNTER_CODE || "").replace(/[^a-z0-9-]/gi, "");
  if (!code) return;
  var s = document.createElement("script");
  s.async = true;
  s.src = "https://" + code + ".goatcounter.com/count.js";
  s.setAttribute("data-goatcounter", "https://" + code + ".goatcounter.com/count");
  document.head.appendChild(s);
})();
