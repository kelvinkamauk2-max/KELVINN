// Cloudflare Turnstile helper for signup and login.
// When the challenge cannot load, show a useful diagnostic instead of leaving
// the sign-in form permanently waiting for a token.
(function () {
  var apiLoading = false;
  var queue = [];
  var loadFailed = false;

  function ready() {
    return window.turnstile && typeof window.turnstile.render === "function";
  }

  function finish(ok) {
    var callbacks = queue.slice();
    queue = [];
    callbacks.forEach(function (cb) { cb(ok); });
  }

  function fail() {
    loadFailed = true;
    apiLoading = false;
    finish(false);
  }

  function whenReady(cb) {
    if (ready()) { cb(true); return; }
    if (loadFailed) { cb(false); return; }
    queue.push(cb);
    if (!apiLoading) {
      apiLoading = true;
      var s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.defer = true;
      s.onerror = fail;
      document.head.appendChild(s);
    }
    if (!whenReady.polling) {
      whenReady.polling = true;
      var tries = 0;
      (function check() {
        if (ready()) {
          whenReady.polling = false;
          apiLoading = false;
          finish(true);
        } else if (tries++ < 150 && !loadFailed) {
          setTimeout(check, 100);
        } else {
          whenReady.polling = false;
          fail();
        }
      })();
    }
  }

  var handles = {};
  var failedElements = {};

  function render(elId) {
    var el = document.getElementById(elId);
    if (!el || !window.TURNSTILE_SITE_KEY || handles[elId] != null) return;
    el.hidden = false;
    el.setAttribute("role", "status");
    el.textContent = "Loading Cloudflare human verification…";
    whenReady(function (ok) {
      if (!ok) {
        failedElements[elId] = true;
        el.textContent = "Cloudflare verification could not load. Check your connection or content blocker, then reload this page. If the problem continues, contact the site administrator.";
        return;
      }
      el.textContent = "";
      try {
        var handle = window.turnstile.render(el, {
          sitekey: window.TURNSTILE_SITE_KEY,
          theme: "auto",
          "expired-callback": function () { el.dataset.expired = "1"; },
          "error-callback": function (errorCode) {
            failedElements[elId] = true;
            var code = errorCode ? " (code " + String(errorCode).slice(0, 32) + ")" : "";
            el.textContent = "Cloudflare verification failed" + code + " on " + location.hostname + ". Check that this exact hostname is allowed in the Turnstile widget, then reload and try again.";
          },
          "timeout-callback": function () {
            failedElements[elId] = true;
            el.textContent = "Cloudflare verification timed out. Please try the human check again.";
          },
          callback: function () { delete el.dataset.expired; delete failedElements[elId]; }
        });
        if (handle == null || handle === "") {
          failedElements[elId] = true;
          el.textContent = "Cloudflare verification did not return a usable widget. Reload this page; if the problem continues, the Turnstile site-key and hostname configuration needs checking.";
          return;
        }
        handles[elId] = handle;
      } catch (e) {
        failedElements[elId] = true;
        el.textContent = "Cloudflare verification could not start. Reload the page or contact the site administrator.";
      }
    });
  }

  function token(elId) {
    var el = document.getElementById(elId);
    if (!window.turnstile || handles[elId] == null || failedElements[elId] ||
        (el && el.dataset.expired === "1")) return "";
    return window.turnstile.getResponse(handles[elId]) || "";
  }

  function reset(elId) {
    var el = document.getElementById(elId);
    delete failedElements[elId];
    if (el) delete el.dataset.expired;
    if (window.turnstile && handles[elId] != null) {
      try { window.turnstile.reset(handles[elId]); } catch (e) {
        failedElements[elId] = true;
      }
    }
  }

  function enabled() { return !!window.TURNSTILE_SITE_KEY; }
  function failed(elId) { return !!failedElements[elId]; }

  window.Captcha = { render: render, token: token, reset: reset, enabled: enabled, failed: failed };
})();
