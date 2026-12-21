// Shared helpers for the newsroom desk, editorial board and story pages.
(function () {
  var client = null;

  function init() {
    if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY || !window.supabase ||
        typeof window.supabase.createClient !== "function") return null;
    if (!client) {
      try { client = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY); }
      catch (e) { client = null; }
    }
    return client;
  }

  async function session() {
    if (!client) init();
    if (!client) return null;
    var r = await client.auth.getSession();
    return (r.data && r.data.session) || null;
  }

  async function profile(userId) {
    var r = await client.from("profiles").select("*").eq("id", userId).maybeSingle();
    if (r.error) throw r.error;
    return r.data;
  }

  async function requireUser() {
    var s = await session();
    if (!s) {
      location.href = "login.html?next=" + encodeURIComponent(location.pathname.split("/").pop());
      return null;
    }
    return s;
  }

  async function logout() {
    if (client) await client.auth.signOut();
    location.href = "newsroom.html";
  }

  function notConfigured(el) {
    if (el) {
      el.textContent =
        "Newsroom accounts are not switched on yet. Add SUPABASE_URL and SUPABASE_ANON_KEY in supabase-config.js (see EDITORIAL-SETUP.md).";
      el.hidden = false;
    }
    return false;
  }

  function todayLabel(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  window.RMS = {
    init: init,
    session: session,
    profile: profile,
    requireUser: requireUser,
    logout: logout,
    notConfigured: notConfigured,
    todayLabel: todayLabel,
    esc: esc,
    ready: function () { return !!client; }
  };
})();
