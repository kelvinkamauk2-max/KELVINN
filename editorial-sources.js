(function () {
  "use strict";
  var sb = window.RMS && window.RMS.init();
  var el = function (id) { return document.getElementById(id); };
  var state = { user: null, stories: [], selected: null, sources: [], readOnly: false, targetStoryId: new URLSearchParams(location.search).get("story") || "" };
  var SOURCE_TYPES = {
    internal_reporting: "Internal reporting",
    background_research: "Background research",
    public_citation: "Public citation",
    image_credit: "Image credit",
    legal_reference: "Legal reference"
  };

  function esc(value) { return window.RMS.esc(value); }
  function status(message, error) {
    el("source-status").textContent = message || "";
    el("source-status").className = "source-status" + (error ? " is-error" : "");
  }
  function formStatus(message, error) {
    el("source-form-status").textContent = message || "";
    el("source-form-status").style.color = error ? "#B91C1C" : "";
  }
  function reviewStatus(message, error) {
    el("review-status").textContent = message || "";
    el("review-status").style.color = error ? "#B91C1C" : "";
  }
  function dateLabel(value) {
    return value ? window.RMS.todayLabel(value) : "Not recorded";
  }
  function isPreviewHost() {
    var host = location.hostname.toLowerCase();
    return host !== "ironteal.pages.dev" && host.endsWith(".ironteal.pages.dev");
  }
  function urlsIn(text) {
    var matches = String(text || "").match(/https?:\/\/[^\s<>"')\]]+/gi) || [];
    return Array.from(new Set(matches.map(function (url) {
      return url.replace(/[.,;:!?]+$/, "");
    })));
  }
  function publicBodyLeaks(publicBody, sources) {
    var text = String(publicBody || "");
    return sources.filter(function (source) {
      return source.source_url && text.indexOf(source.source_url) !== -1;
    });
  }
  function publicBodyUrls(publicBody) {
    return urlsIn(publicBody);
  }
  function isRecorded(url) {
    return state.sources.some(function (source) {
      return String(source.source_url || "").replace(/[.,;:!?]+$/, "") === url;
    });
  }
  function sourceReadOnlyReason() {
    return state.readOnly
      ? "Writes are disabled in this Cloudflare preview because it is connected to the production Supabase project."
      : "";
  }
  function setWriteState() {
    var disabled = !!sourceReadOnlyReason();
    ["save-source", "complete-review"].forEach(function (id) {
      el(id).disabled = disabled || !state.selected;
    });
    el("source-form").querySelectorAll("input,select,textarea,button").forEach(function (control) {
      if (control.id !== "cancel-source") control.disabled = disabled;
    });
    el("public-body").disabled = disabled;
    el("review-confirm").disabled = disabled;
    if (disabled) {
      el("preview-lock").hidden = false;
      document.body.classList.add("source-readonly");
    }
  }
  function renderMetrics() {
    var reviewed = state.stories.filter(function (story) {
      return !!(story.source_privacy_reviewed_at && story.source_privacy_reviewed_by && story.public_body);
    }).length;
    el("metric-stories").textContent = String(state.stories.length);
    el("metric-reviewed").textContent = String(reviewed);
    el("metric-pending").textContent = String(state.stories.length - reviewed);
    el("metric-sources").textContent = String(state.stories.reduce(function (sum, story) {
      return sum + Number(story._sourceCount || 0);
    }, 0));
  }
  function renderStoryList() {
    var q = el("story-search").value.trim().toLowerCase();
    var filter = el("review-filter").value;
    var stories = state.stories.filter(function (story) {
      var reviewed = !!(story.source_privacy_reviewed_at && story.source_privacy_reviewed_by && story.public_body);
      if (filter === "reviewed" && !reviewed) return false;
      if (filter === "pending" && reviewed) return false;
      return !q || (String(story.title || "").toLowerCase().indexOf(q) !== -1) ||
        String(story.status || "").toLowerCase().indexOf(q) !== -1;
    });
    if (!stories.length) {
      el("story-list").innerHTML = '<p class="muted">No stories match this filter.</p>';
      return;
    }
    el("story-list").innerHTML = stories.map(function (story) {
      var reviewed = !!(story.source_privacy_reviewed_at && story.source_privacy_reviewed_by && story.public_body);
      return '<button type="button" class="source-story-choice" data-story="' + esc(story.id) +
        '" aria-current="' + (state.selected && state.selected.id === story.id ? "true" : "false") + '">' +
        "<strong>" + esc(story.title || "Untitled story") + "</strong>" +
        '<small>' + esc(story.status || "unknown") + " · " + (reviewed ? "Reviewed " + esc(dateLabel(story.source_privacy_reviewed_at)) : "Awaiting review") + "</small></button>";
    }).join("");
  }
  function renderUnmatchedUrls() {
    var found = urlsIn(state.selected && state.selected.body);
    var missing = found.filter(function (url) { return !isRecorded(url); });
    el("unmatched-urls").hidden = !missing.length;
    el("unmatched-url-list").innerHTML = missing.map(function (url, index) {
      return '<li><code>' + esc(url) + '</code> <button type="button" data-use-url="' + index + '">Review this URL</button></li>';
    }).join("");
    el("unmatched-url-list").querySelectorAll("[data-use-url]").forEach(function (button) {
      button.addEventListener("click", function () {
        var url = missing[Number(button.getAttribute("data-use-url"))];
        resetSourceForm();
        el("source-url").value = url;
        el("source-title").focus();
        formStatus("Classify this URL and save its private source record before completing review.");
      });
    });
  }
  function renderSources() {
    el("source-record-count").textContent = state.sources.length + (state.sources.length === 1 ? " record" : " records");
    if (!state.sources.length) {
      el("source-record-list").innerHTML = '<p class="muted">No source records are registered for this story yet.</p>';
    } else {
      el("source-record-list").innerHTML = state.sources.map(function (source, index) {
        var title = source.source_title || source.source_url;
        return '<article class="source-record"><div class="source-record-top"><div><strong>' + esc(title) +
          '</strong><a href="' + esc(source.source_url) + '" target="_blank" rel="noopener noreferrer">' + esc(source.source_url) +
          '</a></div><span class="source-count">' + esc(SOURCE_TYPES[source.source_type] || source.source_type) + "</span></div>" +
          (source.verification_note ? "<p>" + esc(source.verification_note) + "</p>" : "") +
          (source.credit_is_public && source.public_credit_text ? '<p><strong>Approved public attribution:</strong> ' + esc(source.public_credit_text) + "</p>" : "") +
          '<div class="source-record-actions"><button type="button" data-edit-source="' + index + '"' + (state.readOnly ? " disabled" : "") + '>Edit record</button>' +
          '<button type="button" data-delete-source="' + index + '"' + (state.readOnly ? " disabled" : "") + '>Delete record</button></div></article>';
      }).join("");
    }
    el("source-record-list").querySelectorAll("[data-edit-source]").forEach(function (button) {
      button.addEventListener("click", function () { editSource(state.sources[Number(button.getAttribute("data-edit-source"))]); });
    });
    el("source-record-list").querySelectorAll("[data-delete-source]").forEach(function (button) {
      button.addEventListener("click", function () { deleteSource(state.sources[Number(button.getAttribute("data-delete-source"))]); });
    });
    renderUnmatchedUrls();
    renderMetrics();
  }
  function resetSourceForm() {
    el("source-id").value = "";
    el("source-url").value = "";
    el("source-title").value = "";
    el("source-type").value = "";
    el("source-note").value = "";
    el("source-credit").value = "";
    el("credit-public").checked = false;
    el("source-form-heading").textContent = "Add a source record";
    el("save-source").textContent = "Save private source";
    formStatus("");
  }
  function editSource(source) {
    if (!source || state.readOnly) return;
    el("source-id").value = source.id;
    el("source-url").value = source.source_url || "";
    el("source-title").value = source.source_title || "";
    el("source-type").value = source.source_type || "background_research";
    el("source-note").value = source.verification_note || "";
    el("source-credit").value = source.public_credit_text || "";
    el("credit-public").checked = !!source.credit_is_public;
    el("source-form-heading").textContent = "Edit private source record";
    el("save-source").textContent = "Update source record";
    el("source-url").focus();
  }
  async function loadSources() {
    var result = await sb.from("story_editorial_sources")
      .select("id,story_id,source_url,source_title,source_type,verification_note,public_credit_text,credit_is_public,created_at,updated_at")
      .eq("story_id", state.selected.id).order("created_at", { ascending: true });
    if (result.error) throw result.error;
    state.sources = result.data || [];
    state.selected._sourceCount = state.sources.length;
    renderSources();
  }
  async function invalidateReviewBeforeSourceChange() {
    if (!state.selected || !state.selected.source_privacy_reviewed_at) return true;
    // A changed source register invalidates the previous human approval.
    // Keep public_body as a draft, but make the reviewed-only RPC return no row.
    var result = await sb.from("stories").update({
      source_privacy_reviewed_at: null,
      source_privacy_reviewed_by: null
    }).eq("id", state.selected.id);
    if (result.error) {
      status("Could not invalidate the previous review before changing sources: " + result.error.message, true);
      return false;
    }
    state.selected.source_privacy_reviewed_at = null;
    state.selected.source_privacy_reviewed_by = null;
    el("selected-state").textContent = "Awaiting review";
    el("selected-state").className = "source-state";
    renderStoryList();
    renderMetrics();
    return true;
  }
  async function selectStory(id) {
    var story = state.stories.find(function (item) { return item.id === id; });
    if (!story) return;
    state.selected = story;
    el("empty-selection").hidden = true;
    el("selected-story").hidden = false;
    el("selected-title").textContent = story.title || "Untitled story";
    el("selected-meta").textContent = [story.status || "unknown status", story.author_name || "Unknown author", "Updated " + dateLabel(story.updated_at)].join(" · ");
    el("selected-state").textContent = story.source_privacy_reviewed_at ? "Human-reviewed" : "Awaiting review";
    el("selected-state").className = "source-state" + (story.source_privacy_reviewed_at ? " is-reviewed" : "");
    el("working-copy").textContent = "Loading private working copy…";
    el("public-body").value = story.public_body || "";
    el("review-confirm").checked = false;
    reviewStatus("");
    resetSourceForm();
    renderStoryList();
    try {
      var bodyResult = await sb.rpc("get_author_story_working_copy", { p_story_id: story.id });
      if (bodyResult.error) throw bodyResult.error;
      story.body = (bodyResult.data && bodyResult.data[0] && bodyResult.data[0].body) || "";
      el("working-copy").textContent = story.body || "No working-copy body is available.";
      await loadSources();
    } catch (error) {
      state.sources = [];
      renderSources();
      status("Could not load the private story or source records: " + (error.message || error), true);
    }
    setWriteState();
  }
  async function loadStories() {
    var result = await sb.rpc("get_editorial_source_story_list");
    if (result.error) throw result.error;
    state.stories = result.data || [];
    var countsResult = await sb.from("story_editorial_sources").select("story_id");
    if (countsResult.error) throw countsResult.error;
    var sourceCounts = {};
    (countsResult.data || []).forEach(function (row) {
      sourceCounts[row.story_id] = (sourceCounts[row.story_id] || 0) + 1;
    });
    state.stories.forEach(function (story) { story._sourceCount = sourceCounts[story.id] || 0; });
    renderMetrics();
    renderStoryList();
    if (state.targetStoryId) {
      var target = state.stories.find(function (story) { return story.id === state.targetStoryId; });
      if (target) {
        await selectStory(target.id);
      } else {
        el("empty-selection").hidden = false;
        el("selected-story").hidden = true;
        el("empty-selection").querySelector("h2").textContent = "Story not in the editorial queue";
        el("empty-selection").querySelector("p").textContent = "Save the story and submit it for editorial review from My Desk first. This register only lists submitted, returned, approved and published stories.";
        status("The requested story is not yet available in the editorial source register.");
      }
    } else if (state.stories.length) {
      await selectStory(state.stories[0].id);
    } else {
      el("empty-selection").hidden = false;
      el("empty-selection").querySelector("h2").textContent = "No newsroom stories found";
      el("empty-selection").querySelector("p").textContent = "Stories will appear here when they are submitted, approved or published.";
    }
  }
  async function saveSource(event) {
    event.preventDefault();
    if (!state.selected) return;
    if (state.readOnly) { formStatus(sourceReadOnlyReason(), true); return; }
    var url = el("source-url").value.trim();
    var type = el("source-type").value;
    var credit = el("source-credit").value.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) { formStatus("Enter a valid HTTP or HTTPS source URL.", true); return; }
    if (!SOURCE_TYPES[type]) { formStatus("Choose the correct source classification before saving.", true); return; }
    if (urlsIn(credit).length) { formStatus("Public attribution text must not contain a source URL. Enter the approved credit wording only.", true); return; }
    if (el("credit-public").checked && (type !== "image_credit" || !credit)) {
      formStatus("Public attribution is available only for image-credit records and requires exact credit wording.", true);
      return;
    }
    var payload = {
      story_id: state.selected.id,
      source_url: url,
      source_title: el("source-title").value.trim(),
      source_type: type,
      verification_note: el("source-note").value.trim(),
      public_credit_text: credit,
      credit_is_public: el("credit-public").checked,
      updated_at: new Date().toISOString()
    };
    if (!await invalidateReviewBeforeSourceChange()) {
      formStatus("Source change was not saved because the previous review could not be safely invalidated.", true);
      return;
    }
    var sourceId = el("source-id").value;
    var result;
    if (sourceId) {
      result = await sb.from("story_editorial_sources").update(payload).eq("id", sourceId).select("id").single();
    } else {
      payload.created_by = state.user.id;
      result = await sb.from("story_editorial_sources").insert(payload).select("id").single();
    }
    if (result.error) { formStatus("Could not save source: " + result.error.message, true); return; }
    await loadSources();
    resetSourceForm();
    formStatus("Private source record saved.");
  }
  async function deleteSource(source) {
    if (!source || state.readOnly) return;
    if (!window.confirm("Delete this private source record? This does not change the story text.")) return;
    if (!await invalidateReviewBeforeSourceChange()) return;
    var result = await sb.from("story_editorial_sources").delete().eq("id", source.id);
    if (result.error) { status("Could not delete source record: " + result.error.message, true); return; }
    await loadSources();
    status("Private source record deleted. The story itself was not changed.");
  }
  async function completeReview() {
    if (!state.selected || state.readOnly) return;
    if (!el("review-confirm").checked) {
      reviewStatus("Confirm that the complete URL and citation review has been performed.", true);
      return;
    }
    var body = el("public-body").value.trim();
    if (!body) { reviewStatus("Reader-safe article text is required.", true); return; }
    var found = urlsIn(state.selected.body);
    var missing = found.filter(function (url) { return !isRecorded(url); });
    if (missing.length) {
      reviewStatus("Review is incomplete: " + missing.length + " URL(s) from the working copy are not classified in the private register.", true);
      renderUnmatchedUrls();
      return;
    }
    var leaks = publicBodyLeaks(body, state.sources);
    if (leaks.length) {
      reviewStatus("Reader-safe copy still contains " + leaks.length + " source URL(s). Source URLs stay private for every classification; keep approved citation wording without links.", true);
      return;
    }
    var publicUrls = publicBodyUrls(body);
    if (publicUrls.length) {
      reviewStatus("Reader-safe copy contains " + publicUrls.length + " URL(s). Remove every source link; only approved citation wording and required image-credit text may appear publicly.", true);
      return;
    }
    var now = new Date().toISOString();
    var result = await sb.from("stories").update({
      public_body: body,
      source_privacy_reviewed_at: now,
      source_privacy_reviewed_by: state.user.id
    }).eq("id", state.selected.id).select("id").single();
    if (result.error) {
      reviewStatus("Could not save the reviewed reader copy: " + result.error.message, true);
      return;
    }
    state.selected.public_body = body;
    state.selected.source_privacy_reviewed_at = now;
    state.selected.source_privacy_reviewed_by = state.user.id;
    el("selected-state").textContent = "Human-reviewed";
    el("selected-state").className = "source-state is-reviewed";
    renderStoryList();
    renderMetrics();
    reviewStatus("Reader-safe copy saved and review recorded. Publication status and schedule were not changed.");
  }
  async function init() {
    if (!sb) { status("Supabase is not configured.", true); return; }
    try {
      var sessionResult = await sb.auth.getSession();
      var session = sessionResult.data && sessionResult.data.session;
      if (!session) { status("Sign in with an editor or administrator account to continue.", true); return; }
      state.user = session.user;
      var profileResult = await sb.from("profiles").select("role,account_status,full_name").eq("id", session.user.id).maybeSingle();
      if (profileResult.error) throw profileResult.error;
      var profile = profileResult.data;
      if (!profile || (profile.role !== "editor" && profile.role !== "admin") ||
          (profile.role !== "admin" && profile.account_status && profile.account_status !== "approved")) {
        status("This private register is available only to approved editors and administrators.", true);
        return;
      }
      el("who").textContent = (profile.full_name || session.user.email) + " · Editorial sources";
      state.readOnly = isPreviewHost() && String(window.SUPABASE_URL || "").indexOf("cdfxfyfaienxromeokxw.supabase.co") !== -1;
      if (state.readOnly) el("preview-lock").hidden = false;
      el("source-workspace").hidden = false;
      await loadStories();
      status(state.readOnly
        ? "Connected to production for read-only preview verification. All writes are blocked."
        : "Private source register ready. Server-side row-level security remains authoritative.");
    } catch (error) {
      status("Could not open the editorial source register: " + (error.message || error), true);
    }
  }

  el("source-form").addEventListener("submit", saveSource);
  el("cancel-source").addEventListener("click", resetSourceForm);
  el("complete-review").addEventListener("click", completeReview);
  el("story-search").addEventListener("input", renderStoryList);
  el("review-filter").addEventListener("change", renderStoryList);
  el("story-list").addEventListener("click", function (event) {
    var button = event.target.closest("[data-story]");
    if (button) selectStory(button.getAttribute("data-story"));
  });
  el("logout").addEventListener("click", function (event) {
    event.preventDefault();
    window.RMS.logout();
  });
  el("source-type").addEventListener("change", function () {
    if (el("source-type").value !== "image_credit") el("credit-public").checked = false;
  });
  init();
})();