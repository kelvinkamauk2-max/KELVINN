// Members-only gate. Include after supabase-config.js on protected pages.
// <script src="gate.js"></script> for members;
// data-staff="1" for staff pages; data-role="admin" for admin-only pages;
// data-roles="admin,journalist,editor,applicant" to name the allowed roles.
(function () {
  var script = document.currentScript;
  var BASE = script && script.src ? script.src.replace(/gate\.js.*$/, "") : "";
  var mode = "member";
  var allowedRoles = null;
  if (script && script.getAttribute("data-roles")) {
    mode = "roles";
    allowedRoles = script.getAttribute("data-roles").split(",").map(function (r) { return r.trim(); });
  } else if (script && script.getAttribute("data-role") === "admin") mode = "admin";
  else if (script && script.getAttribute("data-staff")) mode = "staff";
  var STAFF = { journalist: 1, editor: 1, admin: 1 };
  var READER_HOME = "reader.html";
  var STAFF_HOME = "dashboard.html";

  function next() {
    return encodeURIComponent(location.pathname + location.search);
  }
  function go(page) {
    location.replace(BASE + page);
  }
  function deny() {
    // Signed-out visitors land on the public front page; the login it offers
    // carries ?next so they come back to the page they asked for.
    go("index.html?next=" + next());
  }
  function show() {
    try { sessionStorage.removeItem("ironteal-mfa-hop"); } catch (e) {}
    document.documentElement.classList.remove("it-pending");
  }

  // A stale or half-removed authenticator can make a page and the code check
  // send each other back and forth. After a few hops in a minute, open the
  // check in "stuck" mode, which stops redirecting and explains recovery.
  function toMfa() {
    var key = "ironteal-mfa-hop";
    var now = Date.now();
    var hops = [];
    try { hops = JSON.parse(sessionStorage.getItem(key) || "[]"); } catch (e) {}
    if (!Array.isArray(hops)) hops = [];
    hops = hops.filter(function (t) { return now - t < 60000; });
    hops.push(now);
    try { sessionStorage.setItem(key, JSON.stringify(hops)); } catch (e) {}
    go(hops.length > 3 ? "mfa.html?stuck=1&next=" + next() : "mfa.html?next=" + next());
  }

  // Where a signed-in account belongs when it lacks the page's role.
  function homeFor(role, approval) {
    if (STAFF[role]) return STAFF_HOME;
    if (role === "reader") return READER_HOME;
    if (approval && approval !== "approved") return "pending.html";
    return READER_HOME;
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

  function navRoots() {
    return document.querySelectorAll(".bar nav, .topbar nav, .nnav .wrap, .mainnav .wrap");
  }

  function addNavLink(nav, href, text, first) {
    if (nav.querySelector('a[href$="' + href + '"]')) return;
    var a = document.createElement("a");
    a.href = BASE + href;
    a.textContent = text;
    if (first && nav.firstChild) nav.insertBefore(a, nav.firstChild);
    else nav.appendChild(a);
  }

  // Readers keep the reading pages; the newsroom, archive, editorial tools and
  // Kelvin's portfolio links disappear from their navigation. Staff keep the
  // portfolio but lose the newsroom and archive, which are admin-only now.
  function decorateNav(role) {
    var isAdmin = role === "admin";
    var isStaff = !!STAFF[role];
    var isReader = role === "reader";

    function adjacentSep(node, dir) {
      var n = dir === "next" ? node.nextSibling : node.previousSibling;
      while (n && n.nodeType === 3 && !n.textContent.trim()) {
        n = dir === "next" ? n.nextSibling : n.previousSibling;
      }
      if (!n) return null;
      if (n.nodeType === 3) return /^\s*·\s*$/.test(n.textContent) ? n : null;
      if (n.nodeType === 1 && n.tagName === "SPAN" && /(^|\s)muted(\s|$)/.test(n.className) && n.textContent.trim() === "·") return n;
      return null;
    }
    function removeLink(el) {
      var sep = adjacentSep(el, "next") || adjacentSep(el, "prev");
      el.parentNode.removeChild(el);
      if (sep && sep.parentNode) sep.parentNode.removeChild(sep);
    }
    function removeAll(sel) {
      var list = document.querySelectorAll(sel);
      for (var i = list.length - 1; i >= 0; i--) removeLink(list[i]);
    }

    if (!isStaff) {
      removeAll(
        'a[href$="desk.html"],a[href$="dashboard.html"],a[href$="board.html"],a[href$="admin.html"],a[href$="members-admin.html"]'
      );
    }
    if (!isAdmin) {
      removeAll('a[href$="portfolio.html"]');
    }

    // Signed-in readers get a direct "For you" link; writers get their public portfolio.
    if (isReader) {
      var navs = navRoots();
      for (var n = 0; n < navs.length; n++) addNavLink(navs[n], READER_HOME, "For you", true);
    } else if (role === "journalist" || role === "editor" || role === "applicant") {
      if (!/\/$/.test(location.pathname) && !/index\.html$/.test(location.pathname)) {
        var pnavs = navRoots();
        for (var pn = 0; pn < pnavs.length; pn++) addNavLink(pnavs[pn], "work.html", "Portfolio");
      }
    }

    // The portfolio stores its Log in / Sign up pair in a script-shown box.
    var accountBox = document.getElementById("account-links");
    if (accountBox) accountBox.parentNode.removeChild(accountBox);

    // A signed-in account should never be offered Log in / Sign up.
    var auth = document.querySelectorAll(
      '.bar a[href$="login.html"],.bar a[href$="join.html"],.topbar a[href$="login.html"],.topbar a[href$="join.html"],.topbar-in a[href$="login.html"],.topbar-in a[href$="join.html"],.site-footer a[href$="login.html"],.site-footer a[href$="join.html"]'
    );
    for (var x = auth.length - 1; x >= 0; x--) removeLink(auth[x]);
  }

  // Keep unread notification and conversation badges live across member pages.
  function decorateNotificationBadge(sb, userId) {
    if (!sb || !userId) return;
    var links = document.querySelectorAll('a[href$="notifications.html"]');
    if (!links.length) return;
    var badges = [];
    links.forEach(function (link) {
      var badge = link.querySelector(".it-notification-badge");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "it-notification-badge";
        badge.setAttribute("aria-label", "Unread notifications");
        link.appendChild(badge);
      }
      badges.push(badge);
    });
    function paint(value) {
      var n = Number(value) || 0;
      badges.forEach(function (badge) {
        badge.textContent = n > 99 ? "99+" : String(n);
        badge.hidden = n < 1;
      });
    }
    async function refresh() {
      var result = await sb.from("member_notifications").select("id", { count: "exact", head: true })
        .eq("recipient_id", userId).is("read_at", null);
      if (!result.error) paint(result.count || 0);
    }
    refresh();
    if (!window.__itNotificationChannels) window.__itNotificationChannels = {};
    if (window.__itNotificationChannels[userId]) return;
    window.__itNotificationChannels[userId] = sb.channel("it-notification-badge-" + userId)
      .on("postgres_changes", { event: "*", schema: "public", table: "member_notifications", filter: "recipient_id=eq." + userId }, refresh)
      .subscribe();
    if (!document.getElementById("it-notification-badge-style")) {
      var style = document.createElement("style");
      style.id = "it-notification-badge-style";
      style.textContent = '.it-notification-badge{display:inline-grid;place-items:center;min-width:1.2rem;height:1.2rem;padding:0 .25rem;margin-left:.35rem;border-radius:99px;background:#0f766e;color:#fff;font-size:.68rem;font-weight:800;line-height:1}.it-notification-badge[hidden]{display:none}';
      document.head.appendChild(style);
    }
  }

  // Count unread conversations separately from the general activity feed.
  function decorateMessageBadge(sb, userId) {
    if (!sb || !userId) return;
    var links = document.querySelectorAll('a[href$="messages.html"]');
    if (!links.length) return;
    var badges = [];
    links.forEach(function (link) {
      var badge = link.querySelector(".it-message-badge");
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "it-message-badge";
        badge.setAttribute("aria-label", "Unread conversations");
        link.appendChild(badge);
      }
      badges.push(badge);
    });
    function paint(value) {
      var n = Number(value) || 0;
      badges.forEach(function (badge) {
        badge.textContent = n > 99 ? "99+" : String(n);
        badge.hidden = n < 1;
      });
    }
    async function refresh() {
      var result = await sb.rpc("member_unread_conversation_count");
      if (!result.error) paint(result.data || 0);
    }
    refresh();
    if (!window.__itMessageBadgeChannels) window.__itMessageBadgeChannels = {};
    if (window.__itMessageBadgeChannels[userId]) return;
    window.__itMessageBadgeChannels[userId] = sb.channel("it-message-badge-" + userId)
      .on("postgres_changes", { event: "*", schema: "public", table: "member_messages" }, refresh)
      .subscribe();
    if (!document.getElementById("it-message-badge-style")) {
      var style = document.createElement("style");
      style.id = "it-message-badge-style";
      style.textContent = '.it-message-badge{display:inline-grid;place-items:center;min-width:1.2rem;height:1.2rem;padding:0 .25rem;margin-left:.35rem;border-radius:99px;background:#b45309;color:#fff;font-size:.68rem;font-weight:800;line-height:1}.it-message-badge[hidden]{display:none}';
      document.head.appendChild(style);
    }
  }

  function addAccountLink(role, sb, userId) {
    decorateNotificationBadge(sb, userId);
    decorateMessageBadge(sb, userId);
    var navs = navRoots();
    for (var i = 0; i < navs.length; i++) {
      addNavLink(navs[i], "profile.html", "My profile");
      addNavLink(navs[i], "account.html", "Account");
      if (role === "reader" || role === "journalist" || role === "editor" || role === "admin") addNavLink(navs[i], "following.html", "Following");
      if (role === "reader" || role === "journalist" || role === "editor" || role === "admin") addNavLink(navs[i], "messages.html", "Messages");
      if (role === "reader" || role === "journalist" || role === "editor" || role === "admin") addNavLink(navs[i], "mind-games.html", "Mind Games");
      if (role === "admin") addNavLink(navs[i], "admin.html", "Admin Office");
      if (STAFF[role] && !/security\.html$/.test(location.pathname)) {
        addNavLink(navs[i], "security.html", "Security");
      }
    }
    // Links are injected above, so attach the badge after navigation is complete.
    decorateMessageBadge(sb, userId);

    // Show the signed-in member's avatar in place of the "My profile" label
    // throughout the account navigation, not only on the public homepage.
    if (!sb || !userId) return;

    sb.from("profiles").select("avatar_url, full_name").eq("id", userId).maybeSingle()
      .then(function (result) {
        if (result.error) return;
        var profile = result.data || {};
        var links = document.querySelectorAll('a[href$="profile.html"]');
        links.forEach(function (link) {
          link.classList.add("it-profile-avatar-link");
          link.setAttribute("aria-label", "My profile");
          link.setAttribute("title", "My profile");
          link.textContent = "";

          if (profile.avatar_url) {
            var img = document.createElement("img");
            img.src = profile.avatar_url;
            img.alt = "";
            img.className = "it-nav-avatar";
            img.loading = "eager";
            img.onerror = function () {
              var fallback = document.createElement("span");
              fallback.className = "it-nav-avatar-fallback";
              fallback.textContent = (profile.full_name || "I").trim().charAt(0).toUpperCase();
              link.replaceChildren(fallback);
            };
            link.appendChild(img);
          } else {
            var fallback = document.createElement("span");
            fallback.className = "it-nav-avatar-fallback";
            fallback.textContent = (profile.full_name || "I").trim().charAt(0).toUpperCase();
            link.appendChild(fallback);
          }
        });

        if (!document.getElementById("it-nav-avatar-style")) {
          var style = document.createElement("style");
          style.id = "it-nav-avatar-style";
          style.textContent =
            '.it-profile-avatar-link{display:inline-flex;align-items:center;justify-content:center;padding:.25rem!important;min-width:2.5rem;min-height:2.5rem;vertical-align:middle}' +
            '.it-nav-avatar,.it-nav-avatar-fallback{width:2.15rem;height:2.15rem;border-radius:50%;object-fit:cover;display:inline-flex;align-items:center;justify-content:center;border:2px solid #14B8A6;box-sizing:border-box}' +
            '.it-nav-avatar-fallback{background:#0b2926;color:#5eead4;font-weight:800;font-size:1rem}';
          document.head.appendChild(style);
        }
      });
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

      if (mode === "roles") {
        if (allowedRoles.indexOf(role) === -1) { go(homeFor(role, approval)); return; }
        if (STAFF[role]) {
          if (role !== "admin" && approval !== "approved") { go("pending.html"); return; }
          if (role !== "admin" && await needsMfa(sb)) { toMfa(); return; }
        } else if (role === "reader") {
          if (approval === "declined") {
            await sb.auth.signOut();
            go("members.html?declined=1");
            return;
          }
          var rm = await sb.from("reader_memberships").select("status").eq("user_id", s.user.id).maybeSingle();
          if (rm.data && rm.data.status === "blocked") {
            await sb.auth.signOut();
            go("members.html?blocked=1");
            return;
          }
          if (!rm.data) {
            await sb.from("reader_memberships").upsert(
              { user_id: s.user.id, source: "free" },
              { onConflict: "user_id", ignoreDuplicates: true }
            );
            if (s.user.email) {
              await sb.from("newsletter_subscribers").insert({ email: s.user.email, source: "member" });
            }
          }
        }
        decorateNav(role);
        addAccountLink(role, sb, s.user.id);
        logVisit(sb, s.user.id);
        return show();
      }

      if (mode === "admin") {
        if (role !== "admin") { go(homeFor(role, approval)); return; }
        if (role !== "admin" && await needsMfa(sb)) { toMfa(); return; }
        decorateNav(role);
        addAccountLink(role, sb, s.user.id);
        logVisit(sb, s.user.id);
        return show();
      }

      if (mode === "staff") {
        if (!STAFF[role]) { go(homeFor(role, approval)); return; }
        if (role !== "admin" && approval !== "approved") { go("pending.html"); return; }
        if (role !== "admin" && await needsMfa(sb)) { toMfa(); return; }
        decorateNav(role);
        addAccountLink(role, sb, s.user.id);
        logVisit(sb, s.user.id);
        return show();
      }

      if (STAFF[role]) {
        if (role !== "admin" && approval !== "approved") { go("pending.html"); return; }
        if (role !== "admin" && await needsMfa(sb)) { toMfa(); return; }
        decorateNav(role);
        addAccountLink(role, sb, s.user.id);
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

      decorateNav(role);
      addAccountLink(role, sb, s.user.id);
      logVisit(sb, s.user.id);
      show();
    } catch (e) {
      deny();
    }
  });
})();
