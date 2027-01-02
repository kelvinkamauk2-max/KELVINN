(function () {
  "use strict";
  var select = document.getElementById("it-language");
  if (!select) return;
  var endpoint = window.IT_TRANSLATION_ENDPOINT || "";
  var status = document.getElementById("it-translation-status");
  var originals = [], busy = false, current = "en", retryTarget = "";
  var retryButton = document.createElement("button");
  retryButton.type = "button";
  retryButton.className = "it-translation-retry";
  retryButton.textContent = "Retry translation";
  retryButton.hidden = true;
  retryButton.addEventListener("click", function () {
    if (!busy && retryTarget) translate(retryTarget);
  });
  if (status && status.parentNode) status.parentNode.insertBefore(retryButton, status.nextSibling);
  var excluded = "script,style,noscript,textarea,input,select,option,svg,code,pre,kbd,samp,template,[contenteditable],[data-no-translate],[data-private],#account-links,#globe-discussions,.it-translation-status,.it-translation-retry";
  function say(message) { if (status) status.textContent = message || ""; }
  function eligible(node) {
    if (!node.nodeValue || !node.nodeValue.trim() || node.nodeValue.trim().length < 2) return false;
    var parent = node.parentElement;
    if (!parent || parent.closest(excluded) || parent.closest("[hidden],[aria-hidden='true']")) return false;
    return !/^[\d\s.,:%/+\-–—]+$/.test(node.nodeValue.trim());
  }
  function restore() {
    originals.forEach(function (item) { if (item.node.isConnected) item.node.nodeValue = item.text; });
    originals = []; document.documentElement.lang = "en"; document.documentElement.dir = "ltr";
    current = "en"; say("");
  }
  function collect() {
    var scope = window.IT_TRANSLATION_TEST_SCOPE;
    var root = scope ? document.querySelector(scope) : document.body;
    if (!root) return [];
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [], node;
    while ((node = walker.nextNode())) if (eligible(node)) nodes.push({ node: node, text: node.nodeValue });
    return nodes;
  }
  function batches(nodes) {
    var result = [], batch = [], size = 0;
    nodes.forEach(function (item) {
      if (batch.length >= 8 || size + item.text.length > 3500) {
        if (batch.length) result.push(batch);
        batch = []; size = 0;
      }
      if (item.text.length <= 3500) { batch.push(item); size += item.text.length; }
    });
    if (batch.length) result.push(batch);
    return result;
  }
  async function translate(target) {
    if (busy) return;
    if (target === "en") { retryTarget = ""; retryButton.hidden = true; restore(); return; }
    if (!endpoint) {
      say("Translation is not configured. The original English page remains available.");
      select.value = "en";
      return;
    }
    if (current !== "en") restore();
    busy = true; retryTarget = target; retryButton.hidden = true;
    select.disabled = true; say("Translating public page text…");
    try {
      var nodes = collect();
      originals = nodes.map(function (x) { return { node: x.node, text: x.text }; });
      var groups = batches(nodes), count = 0;
      if (!groups.length) throw new Error("No translatable page text was found");
      for (var i = 0; i < groups.length; i++) {
        var group = groups[i], controller = new AbortController();
        // Cloudflare AI can take longer on a cold start; keep a bounded 60-second request window.
        var timeout = setTimeout(function () { controller.abort(); }, 60000);
        var response;
        try {
          response = await fetch(endpoint, {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ targetLang: target, segments: group.map(function (x, j) { return { id: String(i) + "-" + String(j), text: x.text }; }) }),
            signal: controller.signal
          });
        } finally { clearTimeout(timeout); }
        var data = null;
        try { data = await response.json(); } catch (parseError) {}
        if (!response.ok) {
          var serviceError = new Error("Translation service returned HTTP " + response.status);
          serviceError.code = data && data.code;
          serviceError.status = response.status;
          throw serviceError;
        }
        if (!data || !Array.isArray(data.translations)) throw new Error("Incomplete translation response");
        var received = {};
        data.translations.forEach(function (entry) {
          var ids = String(entry.id || "").split("-"), groupIndex = Number(ids[0]), itemIndex = Number(ids[1]);
          if (groupIndex === i && group[itemIndex] && typeof entry.text === "string" && entry.text.trim()) received[itemIndex] = entry.text;
        });
        if (Object.keys(received).length !== group.length) throw new Error("Incomplete translation batch");
        Object.keys(received).forEach(function (key) {
          group[Number(key)].node.nodeValue = received[key];
          count++;
        });
      }
      current = target; retryTarget = "";
      document.documentElement.lang = target;
      document.documentElement.dir = target === "ar" ? "rtl" : "ltr";
      say("Translated " + count + " text sections. Machine translation may need editorial review.");
    } catch (error) {
      restore();
      select.value = "en";
      retryTarget = target;
      if (error && error.code === "DAILY_LIMIT") {
        say("Today's free translation allowance has been reached. The original English page is unchanged.");
        retryButton.hidden = true;
        retryTarget = "";
      } else {
        say("Translation is temporarily unavailable. The original English page is unchanged.");
        retryButton.hidden = false;
      }
    } finally {
      busy = false; select.disabled = false;
      if (current === "en" && select.value !== "en") select.value = "en";
    }
  }
  select.addEventListener("change", function () { translate(select.value); });
  window.IT_TRANSLATION_READY = true;
})();