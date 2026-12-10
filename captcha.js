// Cloudflare Turnstile helper for signup and login.
// Inert until TURNSTILE_SITE_KEY is set in supabase-config.js: with no key,
// no script loads and enabled() returns false, so the forms behave as before.
(function () {
  var apiLoading = false;
  var queue = [];

  function ready() {
    return window.turnstile && typeof window.turnstile.render === "function";
  }

  function whenReady(cb) {
    if (ready()) { cb(); return; }
    queue.push(cb);
    if (!apiLoading) {
      apiLoading = true;
      var s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.defer = true;
      document.head.appendChild(s);
    }
    if (!whenReady.polling) {
      whenReady.polling = true;
      var tries = 0;
      (function check() {
        if (ready()) {
          whenReady.polling = false;
          queue.forEach(function (f) { f(); });
          queue = [];
        } else if (tries++ < 150) {
          setTimeout(check, 100);
        }
      })();
    }
  }

  var handles = {};

  function render(elId) {
    var el = document.getElementById(elId);
    if (!el || !window.TURNSTILE_SITE_KEY || handles[elId] != null) return;
    el.hidden = false;
    el.textContent = "Loading the human check…";
    whenReady(function () {
      el.textContent = "";
      handles[elId] = window.turnstile.render(el, {
        sitekey: window.TURNSTILE_SITE_KEY,
        theme: "auto",
        "expired-callback": function () { el.dataset.expired = "1"; },
        callback: function () { delete el.dataset.expired; }
      });
    });
  }

  function token(elId) {
    if (!window.turnstile || handles[elId] == null) return "";
    return window.turnstile.getResponse(handles[elId]) || "";
  }

  function reset(elId) {
    if (window.turnstile && handles[elId] != null) window.turnstile.reset(handles[elId]);
  }

  function enabled() {
    return !!window.TURNSTILE_SITE_KEY;
  }

  window.Captcha = { render: render, token: token, reset: reset, enabled: enabled };
})();
