(function () {
  "use strict";
  var sb = null;
  var realtimeChannel = null;
  function client() {
    if (sb) return sb;
    if (window.supabase && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
      try { sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY); } catch (e) {}
    }
    return sb;
  }
  function el(tag, cls, value) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value != null) node.textContent = value;
    return node;
  }
  function status(value) {
    var node = document.getElementById("notifications-status");
    if (node) node.textContent = value || "";
  }
  function storyHref(id) {
    return "stories/" + encodeURIComponent(id) + ".html";
  }
  async function markRead(db, id) {
    var r = await db.from("member_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id);
    if (r.error) throw r.error;
  }
  async function init() {
    var list = document.getElementById("notification-list");
    if (!list) return;
    var db = client();
    if (!db) { status("Notifications are temporarily unavailable."); return; }
    var sessionResult = await db.auth.getSession();
    var user = sessionResult.data && sessionResult.data.session && sessionResult.data.session.user;
    if (!user) {
      status("Sign in to view your notifications.");
      var login = el("a", "btn", "Sign in");
      login.href = "login.html?next=notifications.html";
      list.replaceChildren(login);
      return;
    }
    status("Loading your notifications…");
    var result = await db.from("member_notifications")
      .select("id,actor_id,kind,story_id,comment_id,conversation_id,created_at,read_at")
      .eq("recipient_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (result.error) {
      status("Notifications could not load. Please check that Migration 26 has been run.");
      return;
    }
    var rows = result.data || [];
    if (!realtimeChannel) {
      realtimeChannel = db.channel("it-notifications-live-" + user.id)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "member_notifications", filter: "recipient_id=eq." + user.id }, function () {
          status("A new notification just arrived.");
          init().catch(function () { status("A new notification arrived. Refresh to view it."); });
        })
        .subscribe();
    }
    var actorIds = Array.from(new Set(rows.map(function (r) { return r.actor_id; }).filter(Boolean)));
    var storyIds = Array.from(new Set(rows.map(function (r) { return r.story_id; }).filter(Boolean)));
    var profiles = {}, stories = {};
    if (actorIds.length) {
      var p = await db.from("profiles").select("id,full_name,username,avatar_url").in("id", actorIds);
      if (!p.error) (p.data || []).forEach(function (x) { profiles[x.id] = x; });
    }
    if (storyIds.length) {
      var s = await db.from("stories").select("id,title").in("id", storyIds);
      if (!s.error) (s.data || []).forEach(function (x) { stories[x.id] = x; });
    }
    list.replaceChildren();
    var unread = rows.filter(function (r) { return !r.read_at; }).length;
    var count = document.getElementById("notification-count");
    if (count) count.textContent = unread ? unread + " unread" : "All caught up";
    var markAll = document.getElementById("mark-all-read");
    if (markAll) markAll.hidden = unread === 0;
    if (!rows.length) {
      status("You're all caught up. New followers and comments on your stories will appear here.");
      return;
    }
    status(rows.length + (rows.length === 1 ? " notification" : " notifications"));
    rows.forEach(function (row) {
      var actor = profiles[row.actor_id] || {};
      var actorName = actor.full_name || actor.username || "An IronTeal member";
      var card = el("article", "notification-item" + (row.read_at ? " is-read" : " is-unread"));
      var avatar = el("span", "notification-avatar");
      if (actor.avatar_url && /^https?:\/\//i.test(actor.avatar_url)) {
        var img = el("img"); img.src = actor.avatar_url; img.alt = ""; img.loading = "lazy";
        img.onerror = function () { avatar.textContent = actorName.slice(0, 1).toUpperCase(); };
        avatar.appendChild(img);
      } else avatar.textContent = actorName.slice(0, 1).toUpperCase();
      card.appendChild(avatar);
      var body = el("div", "notification-copy");
      var message = row.kind === "new_follower"
        ? actorName + " started following you."
        : row.kind === "new_message"
          ? actorName + " sent you a private message."
          : actorName + " commented on your story" + (stories[row.story_id] && stories[row.story_id].title ? ": " + stories[row.story_id].title : ".");
      var link = el("a", "notification-message", message);
      if (row.kind === "new_follower" && row.actor_id) link.href = "profile-view.html?id=" + encodeURIComponent(row.actor_id);
      else if (row.kind === "new_message" && row.conversation_id) link.href = "messages.html?conversation_id=" + encodeURIComponent(row.conversation_id);
      else if (row.story_id) link.href = storyHref(row.story_id);
      else link.href = "published.html";
      body.appendChild(link);
      var time = el("time", "notification-time", new Date(row.created_at).toLocaleString(undefined, {
        day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit"
      }));
      time.dateTime = row.created_at;
      body.appendChild(time);
      card.appendChild(body);
      if (!row.read_at) {
        var read = el("button", "notification-read", "Mark read");
        read.type = "button";
        read.addEventListener("click", async function () {
          read.disabled = true;
          try {
            await markRead(db, row.id);
            row.read_at = new Date().toISOString();
            card.classList.remove("is-unread"); card.classList.add("is-read");
            read.remove();
            if (count) {
              unread = Math.max(0, unread - 1);
              count.textContent = unread ? unread + " unread" : "All caught up";
            }
            if (markAll && unread === 0) markAll.hidden = true;
          } catch (e) {
            read.disabled = false; status("Could not mark this notification as read.");
          }
        });
        card.appendChild(read);
      }
      list.appendChild(card);
    });
    if (markAll) markAll.onclick = async function () {
      markAll.disabled = true;
      var updated = await db.from("member_notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("recipient_id", user.id).is("read_at", null);
      if (updated.error) {
        status("Could not mark all notifications as read.");
        markAll.disabled = false; return;
      }
      list.querySelectorAll(".notification-item").forEach(function (card) {
        card.classList.remove("is-unread"); card.classList.add("is-read");
        var button = card.querySelector(".notification-read"); if (button) button.remove();
      });
      if (count) count.textContent = "All caught up";
      markAll.hidden = true; markAll.disabled = false;
    };
  }
  document.addEventListener("DOMContentLoaded", function () {
    init().catch(function () { status("Notifications could not load. Please refresh."); });
  });
})();
