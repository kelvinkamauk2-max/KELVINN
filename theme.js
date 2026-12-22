// Light/dark theme. Remembers the visitor's choice and adds a toggle button
// to the page bar on pages that do not already have one.
(function () {
  var KEY = "ironteal-theme";
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  if (saved === "dark" || saved === "light") root.setAttribute("data-theme", saved);

  function systemDark() {
    return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  function current() {
    var t = root.getAttribute("data-theme");
    return t === "dark" || t === "light" ? t : (systemDark() ? "dark" : "light");
  }
  function sunSvg() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  }
  function moonSvg() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  }
  function paint(btn) {
    var dark = current() === "dark";
    btn.classList.toggle("is-dark", dark);
    btn.setAttribute("aria-pressed", dark ? "true" : "false");
    var label = dark ? "Switch to light mode" : "Switch to dark mode";
    btn.setAttribute("aria-label", label);
    btn.title = label;
  }
  function make() {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "theme-btn";
    b.id = "theme-toggle";
    b.innerHTML = '<span class="ico-sun">' + sunSvg() + '</span><span class="ico-moon">' + moonSvg() + "</span>";
    return b;
  }
  function brandHome() {
    var script = document.querySelector('script[src$="theme.js"]');
    var home = script ? new URL("index.html", script.src).href : new URL("index.html", location.href).href;
    document.querySelectorAll(".barbrand").forEach(function (brand) {
      if (brand.tagName === "A") { brand.href = home; return; }
      var link = document.createElement("a");
      link.className = brand.className;
      link.href = home;
      link.setAttribute("aria-label", "IronTeal home");
      while (brand.firstChild) link.appendChild(brand.firstChild);
      brand.parentNode.replaceChild(link, brand);
    });
    document.querySelectorAll(".auth-top > a").forEach(function (link) {
      link.href = home;
      link.setAttribute("aria-label", "IronTeal home");
    });
    var mark = document.querySelector(".mark-badge");
    if (mark && mark.parentNode && mark.parentNode.tagName !== "A") {
      var a = document.createElement("a");
      a.href = home;
      a.setAttribute("aria-label", "IronTeal home");
      mark.parentNode.insertBefore(a, mark);
      a.appendChild(mark);
    }
  }

  function start() {
    brandHome();
    var btn = document.getElementById("theme-toggle");
    if (!btn) {
      var nav = document.querySelector(".bar nav");
      if (nav) { btn = make(); nav.appendChild(btn); }
    }
    if (!btn) return;
    paint(btn);
    btn.addEventListener("click", function () {
      var next = current() === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try { localStorage.setItem(KEY, next); } catch (e) {}
      paint(btn);
    });
    if (window.matchMedia) {
      var mq = window.matchMedia("(prefers-color-scheme: dark)");
      if (mq.addEventListener) mq.addEventListener("change", function () {
        if (!root.getAttribute("data-theme")) paint(btn);
      });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
