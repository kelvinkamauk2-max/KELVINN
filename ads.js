// Ad and sponsor slots. Every [data-ad-slot] element is filled by one of:
// 1) Google AdSense, once ADSENSE_CLIENT holds a publisher ID (public, e.g. "ca-pub-1234567890123456");
// 2) the latest live partner booking from ad_orders (non-newsletter packages);
// 3) a house promotion for advertise.html.
// Load after supabase-config.js (and rms.js where present).
(function () {
  var script = document.currentScript;
  var BASE = script && script.src ? script.src.replace(/ads\.js.*$/, "") : "";
  var ADSENSE_CLIENT = "";

  function slots() {
    return Array.prototype.slice.call(document.querySelectorAll("[data-ad-slot]"));
  }

  function client() {
    if (typeof RMS !== "undefined" && RMS.init) return RMS.init();
    if (window.supabase && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
      return window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
    }
    return null;
  }

  function paintAdsense() {
    if (!window.adsbygoogle) {
      var s = document.createElement("script");
      s.async = true;
      s.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + encodeURIComponent(ADSENSE_CLIENT);
      s.crossOrigin = "anonymous";
      document.head.appendChild(s);
    }
    slots().forEach(function (slot) {
      slot.textContent = "";
      slot.classList.add("ad-filled");
      var ins = document.createElement("ins");
      ins.className = "adsbygoogle";
      ins.style.display = "block";
      ins.setAttribute("data-ad-client", ADSENSE_CLIENT);
      ins.setAttribute("data-ad-format", "auto");
      ins.setAttribute("data-full-width-responsive", "true");
      if (slot.getAttribute("data-ad-slot")) ins.setAttribute("data-ad-slot", slot.getAttribute("data-ad-slot"));
      slot.appendChild(ins);
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {}
    });
  }

  function fill(slot, node) {
    slot.textContent = "";
    slot.classList.add("ad-filled");
    slot.appendChild(node);
  }

  function sponsorNode(row) {
    var wrap = document.createElement("div");
    var label = document.createElement("p");
    label.className = "ad-label";
    label.textContent = "Sponsored · " + row.business;
    wrap.appendChild(label);
    if (row.message) {
      var text = document.createElement("p");
      text.className = "ad-text";
      text.textContent = row.message;
      wrap.appendChild(text);
    }
    if (/^https?:\/\//i.test(row.link_url || "")) {
      var p = document.createElement("p");
      p.className = "ad-link";
      var a = document.createElement("a");
      a.href = row.link_url;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = "Learn more →";
      p.appendChild(a);
      wrap.appendChild(p);
    }
    return wrap;
  }

  function houseNode() {
    var wrap = document.createElement("div");
    var label = document.createElement("p");
    label.className = "ad-label";
    label.textContent = "Advertise here";
    wrap.appendChild(label);
    var text = document.createElement("p");
    text.className = "ad-text";
    text.textContent = "Reach readers across seven beats with a newsletter sponsor block, a clearly labelled sponsored story or a display placement.";
    wrap.appendChild(text);
    var p = document.createElement("p");
    p.className = "ad-link";
    var a = document.createElement("a");
    a.href = BASE + "advertise.html";
    a.textContent = "See rates and book →";
    p.appendChild(a);
    wrap.appendChild(p);
    return wrap;
  }

  function start() {
    var list = slots();
    if (!list.length) return;
    if (ADSENSE_CLIENT) { paintAdsense(); return; }
    var sb = client();
    if (!sb) { list.forEach(function (slot) { fill(slot, houseNode()); }); return; }
    sb.from("ad_orders")
      .select("business,package,message,link_url")
      .eq("status", "live")
      .order("created_at", { ascending: false })
      .limit(8)
      .then(function (r) {
        var row = null;
        if (!r.error && r.data) {
          for (var i = 0; i < r.data.length; i++) {
            var x = r.data[i];
            if (!x.business) continue;
            if ((x.package || "").toLowerCase().indexOf("newsletter") > -1) continue;
            row = x;
            break;
          }
        }
        list.forEach(function (slot) { fill(slot, row ? sponsorNode(row) : houseNode()); });
      }, function () {
        list.forEach(function (slot) { fill(slot, houseNode()); });
      });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
