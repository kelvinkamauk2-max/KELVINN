/* IronTeal member comments. Loaded by story.html after the Supabase client. */
(function () {
  "use strict";

  function initials(name) {
    return String(name || "IT").trim().split(/\s+/).slice(0, 2)
      .map(function (part) { return part.charAt(0).toUpperCase(); }).join("") || "IT";
  }

  function safeAvatar(value) {
    var url = String(value || "").trim();
    return /^https?:\/\//i.test(url) ? url : "";
  }

  function formatDate(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return "";
    return date.toLocaleString(undefined, {
      day: "numeric", month: "short", year: "numeric",
      hour: "numeric", minute: "2-digit"
    });
  }

  function makeAvatar(profile, name) {
    var wrap = document.createElement("span");
    wrap.className = "it-comment-avatar";
    wrap.setAttribute("aria-hidden", "true");
    var url = safeAvatar(profile && profile.avatar_url);
    if (url) {
      var img = document.createElement("img");
      img.src = url;
      img.alt = "";
      img.loading = "lazy";
      img.onerror = function () {
        wrap.textContent = initials(name);
      };
      wrap.appendChild(img);
    } else {
      wrap.textContent = initials(name);
    }
    return wrap;
  }

  function addStyles() {
    if (document.getElementById("it-comments-style")) return;
    var style = document.createElement("style");
    style.id = "it-comments-style";
    style.textContent =
      ".it-comments{margin:2.5rem 0;padding:1.5rem 0;border-top:1px solid var(--line,#d8e2df)}" +
      ".it-comments h2{margin:0 0 .35rem}.it-comments-intro{color:var(--muted,#64748b);margin:.25rem 0 1.25rem}" +
      ".it-comment-list{display:grid;gap:1rem;margin:1.25rem 0}" +
      ".it-comment{display:grid;grid-template-columns:2.65rem minmax(0,1fr);gap:.8rem;align-items:start}" +
      ".it-comment-avatar{width:2.55rem;height:2.55rem;border-radius:50%;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#0b2926;color:#5eead4;border:1px solid #14b8a6;font-weight:800;flex:none}" +
      ".it-comment-avatar img{width:100%;height:100%;object-fit:cover}" +
      ".it-comment-head{display:flex;gap:.55rem;align-items:baseline;flex-wrap:wrap;margin:.05rem 0 .3rem}" +
      ".it-comment-head a{font-weight:700;color:inherit;text-decoration:none}.it-comment-head a:hover{text-decoration:underline}" +
      ".it-comment-date{font-size:.78rem;color:var(--muted,#64748b)}" +
      ".it-comment-body{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65}" +
      ".it-comment-form{display:grid;gap:.65rem;margin-top:1.4rem}" +
      ".it-comment-form textarea{width:100%;min-height:105px;resize:vertical;padding:.85rem;border:1px solid var(--line,#cbd5d1);border-radius:10px;background:var(--surface,#fff);color:inherit;font:inherit}" +
      ".it-comment-actions{display:flex;gap:.8rem;align-items:center;flex-wrap:wrap}" +
      ".it-comment-submit{border:0;border-radius:999px;padding:.7rem 1.15rem;background:#0f766e;color:#fff;font-weight:700;cursor:pointer}" +
      ".it-comment-submit:disabled{opacity:.55;cursor:wait}.it-comment-status{font-size:.9rem;color:var(--muted,#64748b);margin:0}" +
      ".it-comment-login{display:inline-block;margin-top:1rem;font-weight:700;color:var(--accent,#0f766e)}" +
      "@media(max-width:600px){.it-comments{padding-top:1.2rem}.it-comment{grid-template-columns:2.3rem minmax(0,1fr);gap:.65rem}.it-comment-avatar{width:2.2rem;height:2.2rem}}";
    document.head.appendChild(style);
  }

  async function init(sb, storyId) {
    var host = document.getElementById("story");
    if (!host || !sb || document.getElementById("it-comments")) return;
    addStyles();

    var section = document.createElement("section");
    section.className = "it-comments";
    section.id = "it-comments";
    var heading = document.createElement("h2");
    heading.textContent = "Community discussion";
    section.appendChild(heading);
    var intro = document.createElement("p");
    intro.className = "it-comments-intro";
    intro.textContent = "Join the conversation. Be thoughtful and respectful.";
    section.appendChild(intro);
    var status = document.createElement("p");
    status.className = "it-comment-status";
    status.setAttribute("role", "status");
    status.textContent = "Loading comments…";
    section.appendChild(status);
    var list = document.createElement("div");
    list.className = "it-comment-list";
    section.appendChild(list);
    var formArea = document.createElement("div");
    section.appendChild(formArea);
    var storyBody = host.querySelector(".storybody");
    if (storyBody && storyBody.nextSibling) host.insertBefore(section, storyBody.nextSibling);
    else host.appendChild(section);

    var sessionResult = await sb.auth.getSession();
    var session = sessionResult && sessionResult.data && sessionResult.data.session;
    var user = session && session.user;

    // Mirror the reader gate: create a free membership on first signed-in visit.
    // ON CONFLICT DO NOTHING preserves a previously blocked membership.
    if (user) {
      try {
        await sb.from("reader_memberships").upsert(
          { user_id: user.id, source: "free" },
          { onConflict: "user_id", ignoreDuplicates: true }
        );
      } catch (e) {}
    }

    async function loadComments() {
      status.textContent = "Loading comments…";
      list.textContent = "";
      var result = await sb.from("story_comments")
        .select("id,story_id,author_id,body,created_at,profiles!story_comments_author_id_fkey(full_name,username,avatar_url)")
        .eq("story_id", storyId)
        .order("created_at", { ascending: true })
        .limit(100);
      if (result.error) {
        status.textContent = "Comments are temporarily unavailable. Please try again later.";
        return;
      }
      var rows = result.data || [];
      status.textContent = rows.length
        ? rows.length + (rows.length === 1 ? " comment" : " comments")
        : "No comments yet. Start the conversation.";
      rows.forEach(function (row) {
        var profile = row.profiles || {};
        var name = String(profile.full_name || profile.username || "IronTeal member");
        var item = document.createElement("article");
        item.className = "it-comment";
        item.appendChild(makeAvatar(profile, name));
        var content = document.createElement("div");
        var meta = document.createElement("div");
        meta.className = "it-comment-head";
        var author = document.createElement("a");
        author.href = "profile-view.html?id=" + encodeURIComponent(row.author_id);
        author.textContent = name;
        meta.appendChild(author);
        var date = document.createElement("time");
        date.className = "it-comment-date";
        date.dateTime = row.created_at || "";
        date.textContent = formatDate(row.created_at);
        meta.appendChild(date);
        content.appendChild(meta);
        var body = document.createElement("p");
        body.className = "it-comment-body";
        body.textContent = row.body || "";
        content.appendChild(body);
        if (user && (user.id === row.author_id)) {
          var remove = document.createElement("button");
          remove.type = "button";
          remove.className = "copy-link";
          remove.textContent = "Delete";
          remove.style.marginTop = ".45rem";
          remove.addEventListener("click", async function () {
            if (!window.confirm("Delete this comment?")) return;
            remove.disabled = true;
            var deleted = await sb.from("story_comments").delete().eq("id", row.id);
            if (deleted.error) {
              status.textContent = "This comment could not be deleted.";
              remove.disabled = false;
            } else {
              await loadComments();
            }
          });
          content.appendChild(remove);
        }
        item.appendChild(content);
        list.appendChild(item);
      });
    }

    await loadComments();

    if (!user) {
      var login = document.createElement("a");
      login.className = "it-comment-login";
      login.href = "members.html?next=" + encodeURIComponent(location.pathname + location.search);
      login.textContent = "Sign in to join the discussion";
      formArea.appendChild(login);
      return;
    }

    var form = document.createElement("form");
    form.className = "it-comment-form";
    var label = document.createElement("label");
    label.textContent = "Add a comment";
    label.htmlFor = "it-comment-input";
    form.appendChild(label);
    var input = document.createElement("textarea");
    input.id = "it-comment-input";
    input.maxLength = 2000;
    input.required = true;
    input.placeholder = "Share a thoughtful response…";
    form.appendChild(input);
    var actions = document.createElement("div");
    actions.className = "it-comment-actions";
    var submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "it-comment-submit";
    submit.textContent = "Post comment";
    actions.appendChild(submit);
    var formStatus = document.createElement("p");
    formStatus.className = "it-comment-status";
    formStatus.setAttribute("role", "status");
    actions.appendChild(formStatus);
    form.appendChild(actions);
    formArea.appendChild(form);

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      var body = input.value.trim();
      if (!body || body.length > 2000) {
        formStatus.textContent = "Write a comment of 1–2,000 characters.";
        return;
      }
      submit.disabled = true;
      formStatus.textContent = "Posting…";
      var posted = await sb.from("story_comments").insert({
        story_id: storyId,
        author_id: user.id,
        body: body
      });
      if (posted.error) {
        formStatus.textContent = "Your comment could not be posted. Please sign in again or retry.";
        submit.disabled = false;
        return;
      }
      input.value = "";
      formStatus.textContent = "Comment posted.";
      submit.disabled = false;
      await loadComments();
    });
  }

  window.IronTealComments = { init: init };
})();
