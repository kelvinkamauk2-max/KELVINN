(function () {
  "use strict";
  var form = document.getElementById("iron-contact-form");
  if (!form) return;
  var status = document.getElementById("contact-form-status");
  var button = form.querySelector('button[type="submit"]');

  function show(message, kind) {
    if (!status) return;
    status.textContent = message;
    status.dataset.state = kind || "info";
    status.setAttribute("role", kind === "error" ? "alert" : "status");
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!form.reportValidity()) return;

    // Honeypot: silently accept bot submissions without forwarding them.
    var trap = form.querySelector('[name="_gotcha"]');
    if (trap && trap.value) {
      form.reset();
      show("Thank you. Your message has been received.", "success");
      return;
    }

    var endpoint = window.IRONTEAL_FORMSPREE_ENDPOINT || "";
    if (!/^https:\/\/formspree\.io\/f\/[A-Za-z0-9]+$/.test(endpoint)) {
      show("The online form is being connected. Please use the email or WhatsApp links above for now.", "error");
      return;
    }

    var originalLabel = button ? button.textContent : "";
    if (button) { button.disabled = true; button.textContent = "Sending…"; }
    show("Sending your message…", "info");
    try {
      var response = await fetch(endpoint, {
        method: "POST",
        body: new FormData(form),
        headers: { Accept: "application/json" }
      });
      var result = {};
      try { result = await response.json(); } catch (_) {}
      if (!response.ok) {
        var detail = result.errors && result.errors.map(function (item) { return item.message; }).join(" ");
        throw new Error(detail || "The form service could not accept your message.");
      }
      form.reset();
      show("Thank you. Your message has been sent to the IronTeal desk.", "success");
    } catch (error) {
      show(error.message || "We could not send your message. Please use the email link above.", "error");
    } finally {
      if (button) { button.disabled = false; button.textContent = originalLabel; }
    }
  });
})();
