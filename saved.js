(function () {
  "use strict";
  var KEY = "ironteal-saved";
  var sb = null;
  function localIds() {
    try {
      var ids = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(ids) ? ids.filter(function (x) { return typeof x === "string"; }) : [];
    } catch (e) { return []; }
  }
  function writeLocal(ids) {
    try { localStorage.setItem(KEY, JSON.stringify(ids.slice(-200))); } catch (e) {}
  }
  function status(message) {
    var el = document.getElementById("saved-status");
    if (el) el.textContent = message || "";
  }
  function client() {
    if (sb) return sb;
    if (window.supabase && window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
      try { sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY); } catch (e) {}
    }
    return sb;
  }
  async function sessionUser() {
    var db = client();
    if (!db) return null;
    var r = await db.auth.getSession();
    return r.data && r.data.session && r.data.session.user || null;
  }
  async function syncLocal(user) {
    var db = client(), ids = localIds();
    if (!db || !user || !ids.length) return;
    for (var i = 0; i < ids.length; i++) {
      var r = await db.from("saved_stories").upsert(
        { user_id: user.id, story_id: ids[i] },
        { onConflict: "user_id,story_id", ignoreDuplicates: true }
      );
      if (r.error) { status("Some device-only saves could not sync yet."); return; }
    }
  }
  async function initButton() {
    var btn = document.getElementById("save-story");
    if (!btn) return;
    var storyId = btn.getAttribute("data-story-id");
    if (!storyId) return;
    var user = null;
    try { user = await sessionUser(); if (user) await syncLocal(user); } catch (e) {}
    var saved = localIds().indexOf(storyId) >= 0;
    if (user) {
      var check = await client().from("saved_stories").select("story_id")
        .eq("user_id", user.id).eq("story_id", storyId).maybeSingle();
      if (!check.error) saved = !!check.data;
    }
    function paint() {
      btn.textContent = saved ? "Saved ✓" : "Save for later";
      btn.setAttribute("aria-pressed", saved ? "true" : "false");
      btn.classList.toggle("is-copied", saved);
    }
    paint();
    btn.addEventListener("click", async function () {
      if (btn.disabled) return;
      btn.disabled = true;
      var next = !saved, ids = localIds();
      ids = ids.filter(function (x) { return x !== storyId; });
      if (next) ids.push(storyId);
      writeLocal(ids);
      if (user) {
        var result = next
          ? await client().from("saved_stories").upsert(
              { user_id: user.id, story_id: storyId },
              { onConflict: "user_id,story_id", ignoreDuplicates: true })
          : await client().from("saved_stories").delete()
              .eq("user_id", user.id).eq("story_id", storyId);
        if (result.error) {
          status("Your save could not sync. Please try again after signing in again.");
          ids = ids.filter(function (x) { return x !== storyId; });
          if (saved) ids.push(storyId);
          writeLocal(ids);
          btn.disabled = false;
          return;
        }
      }
      saved = next;
      paint();
      status(saved ? "Added to your reading list." : "Removed from your reading list.");
      btn.disabled = false;
    });
  }
  function makeCard(story, createdAt) {
    var card = document.createElement("article");
    card.className = "storycard";
    if (story.cover_url) {
      var img = document.createElement("img");
      img.className = "thumb"; img.loading = "lazy"; img.alt = "";
      img.src = /^https?:\/\//i.test(story.cover_url) ? story.cover_url : story.cover_url.replace(/^\//, "");
      card.appendChild(img);
    }
    var kicker = document.createElement("p");
    kicker.className = "kicker"; kicker.textContent = story.category || "IronTeal";
    card.appendChild(kicker);
    var h = document.createElement("h2");
    var a = document.createElement("a");
    a.href = "stories/" + encodeURIComponent(story.id) + ".html";
    a.textContent = story.title || "Untitled story";
    h.appendChild(a); card.appendChild(h);
    if (story.dek) {
      var d = document.createElement("p"); d.className = "muted";
      d.textContent = story.dek; card.appendChild(d);
    }
    var row = document.createElement("p"); row.className = "muted";
    row.textContent = createdAt ? "Saved " + new Date(createdAt).toLocaleDateString() : "Saved on this device";
    card.appendChild(row);
    var remove = document.createElement("button");
    remove.type = "button"; remove.className = "btn alt"; remove.textContent = "Remove";
    remove.addEventListener("click", async function () {
      var ids = localIds().filter(function (x) { return x !== story.id; });
      writeLocal(ids);
      if (window.__ironTealSavedUser && client()) {
        var r = await client().from("saved_stories").delete()
          .eq("user_id", window.__ironTealSavedUser.id).eq("story_id", story.id);
        if (r.error) status("Removed on this device, but account sync failed.");
      }
      renderList();
    });
    card.appendChild(remove);
    return card;
  }
  async function renderList() {
    var list = document.getElementById("saved-list");
    if (!list) return;
    list.replaceChildren();
    var user = null, saved = [];
    try { user = await sessionUser(); } catch (e) {}
    window.__ironTealSavedUser = user;
    if (user) {
      await syncLocal(user);
      var r = await client().from("saved_stories").select("story_id,created_at")
        .eq("user_id", user.id).order("created_at", { ascending: false });
      if (!r.error && r.data) {
        saved = r.data;
        writeLocal(saved.map(function (x) { return x.story_id; }));
      } else status("Your account reading list could not load. Showing this device's saved articles.");
    }
    if (!user || !saved.length) {
      var ids = localIds();
      if (ids.length) saved = ids.map(function (id) { return { story_id: id, created_at: null }; });
    }
    if (!saved.length) {
      var empty = document.createElement("p"); empty.className = "muted";
      empty.textContent = "You have not saved any articles yet. Open a story and choose “Save for later”.";
      list.appendChild(empty); return;
    }
    var ids = saved.map(function (x) { return x.story_id; });
    var result = await client().from("published_briefs")
      .select("id,title,dek,category,published_at,cover_url").in("id", ids);
    if (result.error || !result.data) {
      status("Saved articles are temporarily unavailable. Please refresh.");
      return;
    }
    var byId = {};
    result.data.forEach(function (s) { byId[s.id] = s; });
    saved.forEach(function (entry) {
      if (byId[entry.story_id]) list.appendChild(makeCard(byId[entry.story_id], entry.created_at));
    });
    if (!list.children.length) {
      var empty = document.createElement("p"); empty.className = "muted";
      empty.textContent = "Your saved articles are no longer published.";
      list.appendChild(empty);
    }
  }
  document.addEventListener("DOMContentLoaded", function () {
    if (document.getElementById("save-story")) initButton();
    if (document.getElementById("saved-list")) renderList();
  });
})();
