// Cookie preference centre. Essential storage (sign-in session, security
// checks, this choice) always runs. Optional analytics stays off until the
// reader accepts. Choice is stored in localStorage under "ironteal-consent"
// and announced with an "ironteal-consent" event so analytics can react.
(function () {
  var KEY = "ironteal-consent";
  var VERSION = 1;
  var BASE = ((document.currentScript && document.currentScript.src) || "consent.js").replace(/consent\.js(\?.*)?$/, "");
  var mem = null;
  var stylesInjected = false;
  var opener = null;
  var banner = null, overlay = null, checkbox = null, dialog = null;

  function read() {
    try {
      var raw = localStorage.getItem(KEY);
      var s = raw ? JSON.parse(raw) : null;
      if (s && s.v === VERSION && typeof s.analytics === "boolean") return s;
    } catch (e) {}
    return mem;
  }

  function write(analytics) {
    var prev = read();
    var state = { v: VERSION, analytics: !!analytics, at: new Date().toISOString() };
    mem = state;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    if (prev && prev.analytics && !state.analytics) {
      location.reload();
      return;
    }
    try {
      window.dispatchEvent(new CustomEvent("ironteal-consent", { detail: state }));
    } catch (e) {}
  }

  function injectStyles() {
    if (stylesInjected) return;
    stylesInjected = true;
    var css = [
      ".cpc-banner{position:fixed;left:1.25rem;bottom:1.25rem;z-index:9998;width:min(24rem,calc(100vw - 2.5rem));background:#0A211E;color:#E7F4F1;border:1px solid rgba(94,234,212,.32);border-radius:.8rem;padding:1.1rem 1.2rem;box-shadow:0 24px 60px rgba(0,0,0,.45);font:400 .86rem/1.5 'Public Sans','Helvetica Neue',Arial,sans-serif}",
      ".cpc-banner[hidden],.cpc-overlay[hidden]{display:none!important}",
      ".cpc-banner .cpc-kicker{margin:0 0 .35rem;font-weight:800;font-size:.7rem;letter-spacing:.14em;text-transform:uppercase;color:#5EEAD4}",
      ".cpc-banner p{margin:0 0 .5rem}",
      ".cpc-banner a{color:#8FE3D7}",
      ".cpc-actions{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.7rem}",
      ".cpc-btn{font:800 .78rem/1 'Public Sans','Helvetica Neue',Arial,sans-serif;letter-spacing:.02em;padding:.6rem .85rem;border-radius:.35rem;border:1px solid transparent;cursor:pointer;transition:transform .15s}",
      ".cpc-btn.cpc-yes,.cpc-btn.cpc-save{background:#2DD4BF;color:#04211D;border-color:#2DD4BF}",
      ".cpc-btn.cpc-no,.cpc-btn.cpc-alt{background:transparent;color:#E7F4F1;border-color:rgba(231,244,241,.4)}",
      ".cpc-btn:hover{transform:translateY(-1px)}",
      ".cpc-overlay{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:1.25rem;background:rgba(2,10,9,.66);backdrop-filter:blur(3px)}",
      ".cpc-dialog{width:min(34rem,100%);max-height:calc(100vh - 2.5rem);max-height:calc(100dvh - 2.5rem);overflow:auto;background:#0A211E;color:#E7F4F1;border:1px solid rgba(94,234,212,.32);border-radius:.9rem;padding:1.5rem 1.5rem 1.2rem;box-shadow:0 30px 80px rgba(0,0,0,.55);font:400 .9rem/1.55 'Public Sans','Helvetica Neue',Arial,sans-serif}",
      ".cpc-dialog:focus{outline:none}",
      ".cpc-dialog h2{font-family:'Source Serif 4',Georgia,serif;font-size:1.5rem;line-height:1.15;margin:0 0 .4rem}",
      ".cpc-row{display:flex;gap:1rem;justify-content:space-between;align-items:flex-start;border-top:1px solid rgba(94,234,212,.14);padding:.9rem 0}",
      ".cpc-row strong{font-size:.95rem}",
      ".cpc-row p{margin:.2rem 0 0;color:#A9C4BF;font-size:.82rem;max-width:22rem}",
      ".cpc-always{flex:none;font-size:.68rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#5EEAD4;border:1px solid rgba(94,234,212,.4);border-radius:2rem;padding:.25rem .6rem}",
      ".cpc-switch{position:relative;flex:none;width:2.6rem;height:1.5rem;cursor:pointer}",
      ".cpc-switch input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer}",
      ".cpc-switch .cpc-track{position:absolute;inset:0;border-radius:2rem;background:rgba(231,244,241,.18);transition:background .2s;pointer-events:none}",
      ".cpc-switch .cpc-track::after{content:'';position:absolute;top:.18rem;left:.18rem;width:1.14rem;height:1.14rem;border-radius:50%;background:#fff;transition:transform .2s}",
      ".cpc-switch input:checked+.cpc-track{background:#14B8A6}",
      ".cpc-switch input:checked+.cpc-track::after{transform:translateX(1.1rem)}",
      ".cpc-switch input:focus-visible+.cpc-track{outline:3px solid #5EEAD4;outline-offset:2px}",
      ".cpc-sronly{position:absolute;width:1px;height:1px;clip:rect(0 0 0 0);overflow:hidden}",
      ".cpc-footnote{color:#7E9996;font-size:.75rem;margin:.9rem 0 0}",
      ".cpc-footlink{background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer}",
      ".cpc-footlink:hover{text-decoration:underline}",
      ".linklike{background:none;border:0;padding:0;font:inherit;color:inherit;text-decoration:underline;cursor:pointer}",
      "@media (prefers-reduced-motion:reduce){.cpc-btn,.cpc-switch .cpc-track,.cpc-switch .cpc-track::after{transition:none}}",
      "@media (max-width:30rem){.cpc-banner{left:0;right:0;bottom:0;width:auto;border-radius:.8rem .8rem 0 0;border-bottom:0;padding:1rem 1.1rem calc(1rem + env(safe-area-inset-bottom,0px))}}"
    ].join("\n");
    var style = document.createElement("style");
    style.id = "cpc-style";
    style.appendChild(document.createTextNode(css));
    document.head.appendChild(style);
  }

  function build() {
    banner = document.createElement("div");
    banner.className = "cpc-banner";
    banner.setAttribute("role", "region");
    banner.setAttribute("aria-label", "Cookie preferences");
    banner.innerHTML =
      '<p class="cpc-kicker">Cookies, kept minimal</p>' +
      '<p>Only what the site needs to work — sign-in and security checks — runs by default. Analytics waits for your say-so. <a class="cpc-policy" href="#">Read the policy</a>.</p>' +
      '<div class="cpc-actions">' +
      '<button type="button" class="cpc-btn cpc-no">Essential only</button>' +
      '<button type="button" class="cpc-btn cpc-yes">Accept analytics</button>' +
      '<button type="button" class="cpc-btn cpc-alt cpc-manage">Manage</button>' +
      "</div>";
    banner.querySelector(".cpc-policy").href = BASE + "policies.html#cookies";

    overlay = document.createElement("div");
    overlay.className = "cpc-overlay";
    overlay.hidden = true;
    overlay.innerHTML =
      '<div class="cpc-dialog" role="dialog" aria-modal="true" aria-labelledby="cpc-title" aria-describedby="cpc-desc" tabindex="-1">' +
      '<h2 id="cpc-title">Cookie preferences</h2>' +
      '<p id="cpc-desc">Choose what IronTeal may keep on this device. You can change this anytime from “Cookie preferences” in the footer.</p>' +
      '<div class="cpc-row"><div><strong>Essential</strong><p>Sign-in session, security checks and your saved choice. These make the site work.</p></div><span class="cpc-always">Always on</span></div>' +
      '<div class="cpc-row"><div><strong>Analytics</strong><p>Cookieless page counts with GoatCounter — totals only, no cross-site tracking, no advertising profiles. Off by default.</p></div>' +
      '<label class="cpc-switch"><input type="checkbox" id="cpc-analytics"><span class="cpc-track"></span><span class="cpc-sronly">Analytics</span></label></div>' +
      '<div class="cpc-actions"><button type="button" class="cpc-btn cpc-alt cpc-cancel">Cancel</button><button type="button" class="cpc-btn cpc-save">Save choices</button></div>' +
      '<p class="cpc-footnote">No advertising, social or cross-site tracking scripts run on this site.</p>' +
      "</div>";

    document.body.appendChild(banner);
    document.body.appendChild(overlay);

    dialog = overlay.querySelector(".cpc-dialog");
    checkbox = overlay.querySelector("#cpc-analytics");

    banner.querySelector(".cpc-no").addEventListener("click", function () { decide(false); });
    banner.querySelector(".cpc-yes").addEventListener("click", function () { decide(true); });
    banner.querySelector(".cpc-manage").addEventListener("click", openPanel);
    overlay.querySelector(".cpc-cancel").addEventListener("click", closePanel);
    overlay.querySelector(".cpc-save").addEventListener("click", function () {
      write(checkbox.checked);
      closePanel(true);
    });
    overlay.addEventListener("click", function (e) { if (e.target === overlay) closePanel(); });
    document.addEventListener("keydown", function (e) {
      if (overlay.hidden) return;
      if (e.key === "Escape") { closePanel(); return; }
      if (e.key !== "Tab") return;
      var f = dialog.querySelectorAll("button, input");
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    document.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("[data-cookie-settings]");
      if (!t) return;
      e.preventDefault();
      openPanel();
    });

    banner.hidden = !!read();
  }

  function decide(analytics) {
    write(analytics);
    banner.hidden = true;
  }

  function showBannerIfUnset() {
    if (!read()) banner.hidden = false;
  }

  function openPanel() {
    if (!overlay) return;
    opener = document.activeElement;
    var state = read();
    checkbox.checked = !!(state && state.analytics);
    banner.hidden = true;
    overlay.hidden = false;
    dialog.focus();
  }

  function closePanel(saved) {
    overlay.hidden = true;
    if (!saved) showBannerIfUnset();
    if (opener && opener.focus) { try { opener.focus(); } catch (e) {} }
    opener = null;
  }

  function addFooterLinks() {
    var targets = document.querySelectorAll("footer .wrap, p.foot");
    for (var i = 0; i < targets.length; i++) {
      var w = targets[i];
      if (w.querySelector(".cpc-footlink")) continue;
      var sep = document.createElement("span");
      sep.textContent = " · ";
      var b = document.createElement("button");
      b.type = "button";
      b.className = "cpc-footlink";
      b.setAttribute("data-cookie-settings", "");
      b.textContent = "Cookie preferences";
      w.appendChild(sep);
      w.appendChild(b);
    }
  }

  window.IRONTEAL_CONSENT = {
    get: read,
    open: openPanel,
    KEY: KEY
  };

  function init() {
    injectStyles();
    build();
    addFooterLinks();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
