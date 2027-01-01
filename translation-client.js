(function () {
  "use strict";
  var select = document.getElementById("it-language");
  if (!select) return;
  var endpoint = window.IT_TRANSLATION_ENDPOINT || "";
  var status = document.getElementById("it-translation-status");
  var originals = [], busy = false, current = "en";
  var excluded = "script,style,noscript,textarea,input,select,option,svg,code,pre,kbd,samp,template,[contenteditable],[data-no-translate],[data-private],#account-links,#globe-discussions,.it-translation-status";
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
    // A test-only scope lets the live-preview browser check exercise one real
    // homepage text segment without consuming the Worker’s daily allowance.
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
    if (target === "en") { restore(); return; }
    if (!endpoint) { say("Translation is not yet configured. Showing English."); select.value = "en"; return; }
    if (current !== "en") restore();
    busy = true; select.disabled = true; say("Translating public page text…");
    try {
      var nodes = collect(); originals = nodes.map(function (x) { return { node: x.node, text: x.text }; });
      var groups = batches(nodes), count = 0;
      for (var i = 0; i < groups.length; i++) {
        var group = groups[i];
        var response = await fetch(endpoint, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ targetLang: target, segments: group.map(function (x, j) { return { id: String(i) + "-" + String(j), text: x.text }; }) })
        });
        if (!response.ok) throw new Error("Translation service unavailable");
        var data = await response.json();
        if (!Array.isArray(data.translations)) throw new Error("Incomplete translation response");
        data.translations.forEach(function (entry) {
          var ids = entry.id.split("-"), groupIndex = Number(ids[0]), itemIndex = Number(ids[1]);
          if (groupIndex === i && group[itemIndex] && typeof entry.text === "string" && entry.text.trim()) {
            group[itemIndex].node.nodeValue = entry.text; count++;
          }
        });
      }
      current = target; document.documentElement.lang = target;
      document.documentElement.dir = target === "ar" ? "rtl" : "ltr";
      say("Translated " + count + " text sections. Machine translation may need editorial review.");
    } catch {
      restore(); select.value = "en";
      say("Translation is temporarily unavailable. The original English page is unchanged.");
    } finally {
      busy = false; select.disabled = false;
      if (current === "en" && select.value !== "en") select.value = "en";
    }
  }
  select.addEventListener("change", function () { translate(select.value); });
  window.IT_TRANSLATION_READY = true;
})();
