// Newsletter signup boxes: every form[data-subscribe] adds its address to
// newsletter_subscribers, with a status line right after the form.
(function () {
  var forms = document.querySelectorAll("form[data-subscribe]");
  if (!forms.length) return;
  var client = null;

  function sb() {
    if (!window.supabase || !window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return null;
    if (!client) client = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
    return client;
  }

  Array.prototype.forEach.call(forms, function (form) {
    var input = form.querySelector('input[type="email"]');
    var button = form.querySelector('button[type="submit"]');
    var note = form.nextElementSibling && form.nextElementSibling.matches("[data-sub-status]")
      ? form.nextElementSibling
      : form.querySelector("[data-sub-status]");
    if (!input || !button || !note) return;

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var email = String(input.value || "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        note.textContent = "That email address doesn't look right.";
        return;
      }
      var c = sb();
      if (!c) { note.textContent = "Subscriptions are not available right now."; return; }
      button.disabled = true;
      var r = await c.from("newsletter_subscribers").insert({
        email: email,
        source: form.getAttribute("data-source") || "site"
      });
      button.disabled = false;
      if (!r.error) {
        form.reset();
        note.textContent = "You're on the list. The next daily digest will reach your inbox.";
        return;
      }
      note.textContent = r.error.code === "23505"
        ? "You're already subscribed — no action needed."
        : "Could not subscribe right now. Please try again later.";
    });
  });
})();
