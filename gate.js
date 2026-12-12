// Members-only gate. Include after supabase-config.js on protected pages.
// <script src="gate.js"></script> for members; data-staff="1" for staff pages.
(function () {
  var script = document.currentScript;
  var BASE = script && script.src ? script.src.replace(/gate\.js.*$/, "") : "";
  var staffOnly = !!(script && script.getAttribute("data-staff"));
  var STAFF = { journalist: 1, editor: 1, admin: 1 };

  function next() {
    return encodeURIComponent(location.pathname + location.search);
  }
  function go(page) {
    location.replace(BASE + page);
  }
  function deny() {
    go("members.html?next=" + next());
  }
  function show() {
    document.documentElement.classList.remove("it-pending");
  }

  if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) {
    deny();
    return;
  }

  function loadLib(cb) {
    if (window.supabase) return cb();
    var s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
    s.onload = cb;
    s.onerror = deny;
    document.head.appendChild(s);
  }

  function hideStaffLinks() {
    var links = document.querySelectorAll(
      'a[href$="desk.html"],a[href$="dashboard.html"],a[href$="board.html"],a[href$="admin.html"],a[href$="members-admin.html"]'
    );
    for (var i = 0; i < links.length; i++) links[i].parentNode.removeChild(links[i]);
  }

  function addAccountLink(role) {
    var navs = document.querySelectorAll(".bar nav, .topbar nav");
    for (var i = 0; i < navs.length; i++) {
      if (!navs[i].querySelector('a[href$="account.html"]')) {
        var a = document.createElement("a");
        a.href = BASE + "account.html";
        a.textContent = "Account";
        navs[i].appendChild(a);
      }
      if (STAFF[role] && !/security\.html$/.test(location.pathname) &&
          !navs[i].querySelector('a[href$="security.html"]')) {
        var sec = document.createElement("a");
        sec.href = BASE + "security.html";
        sec.textContent = "Security";
        navs[i].appendChild(sec);
      }
    }
  }

  // Staff who turned on an authenticator must pass the code check before any staff page opens.
  async function needsMfa(sb) {
    try {
      var r = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      var d = r.data || {};
      return d.nextLevel === "aal2" && d.currentLevel !== "aal2";
    } catch (e) {
      return false;
    }
  }

  function logVisit(sb, userId) {
    try {
      if (sessionStorage.getItem("ironteal-visit")) return;
      sessionStorage.setItem("ironteal-visit", "1");
      sb.from("login_events")
        .insert({
          user_id: userId,
          page: (location.pathname.split("/").pop() || "index.html").slice(0, 120),
          user_agent: (navigator.userAgent || "").slice(0, 300)
        })
        .then(function () {});
    } catch (e) {}
  }

  loadLib(async function () {
    var sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
    try {
      var r = await sb.auth.getSession();
      var s = r.data && r.data.session;
      if (!s) return deny();

      var pr = await sb.from("profiles").select("role, account_status").eq("id", s.user.id).maybeSingle();
      if (pr.error && /account_status/.test(pr.error.message || "")) {
        // The approvals migration has not been run yet; every account counts as approved.
        pr = await sb.from("profiles").select("role").eq("id", s.user.id).maybeSingle();
      }
      var role = pr.data && pr.data.role;
      var approval = (pr.data && pr.data.account_status) || "approved";

      if (staffOnly) {
        if (!STAFF[role]) { go("index.html"); return; }
        if (role !== "admin" && approval !== "approved") { go("pending.html"); return; }
        if (await needsMfa(sb)) { go("mfa.html?next=" + next()); return; }
        addAccountLink(role);
        logVisit(sb, s.user.id);
        return show();
      }

      if (STAFF[role]) {
        if (role !== "admin" && approval !== "approved") { go("pending.html"); return; }
        if (await needsMfa(sb)) { go("mfa.html?next=" + next()); return; }
        addAccountLink(role);
        logVisit(sb, s.user.id);
        return show();
      }

      if (approval === "declined") {
        await sb.auth.signOut();
        go("members.html?declined=1");
        return;
      }
      // Readers read straight away; only writer applications wait for the editor.
      if (approval === "pending" && role !== "reader") {
        go("pending.html");
        return;
      }

      var m = await sb.from("reader_memberships").select("status").eq("user_id", s.user.id).maybeSingle();
      var status = m.data && m.data.status;
      if (status === "blocked") {
        await sb.auth.signOut();
        go("members.html?blocked=1");
        return;
      }
      // An account is all it takes: any approved, signed-in non-staff visitor reads.
      if (!m.data) {
        await sb.from("reader_memberships").upsert(
          { user_id: s.user.id, source: "free" },
          { onConflict: "user_id", ignoreDuplicates: true }
        );
        if (s.user.email) {
          await sb.from("newsletter_subscribers").insert({ email: s.user.email, source: "member" });
        }
      }

      hideStaffLinks();
      addAccountLink(role);
      logVisit(sb, s.user.id);
      show();
    } catch (e) {
      deny();
    }
  });
})();
