(function () {
  "use strict";
  var root = document.getElementById("advertiser-acquisition");
  if (!root || !window.RMS) return;
  var sb = RMS.init();
  if (!sb) return;

  var panel = document.createElement("section");
  panel.className = "rh-card";
  panel.id = "prospect-intelligence";
  panel.style.marginTop = "1rem";
  var heading = document.createElement("h3");
  heading.textContent = "Prospect Intelligence · research and qualification";
  panel.appendChild(heading);
  var intro = document.createElement("p");
  intro.className = "muted";
  intro.textContent = "Prioritise organisations using documented fit, sponsorship relevance, budget signals and access to the right business contact. Scores are internal research aids—not predictions of sales, audience reach or campaign results.";
  panel.appendChild(intro);

  function el(tag, text, cls) {
    var node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function addField(parent, labelText, control) {
    var label = el("label", labelText);
    label.appendChild(control);
    parent.appendChild(label);
    return control;
  }
  function input(type, max) {
    var node = document.createElement("input");
    node.type = type;
    if (max) node.maxLength = max;
    return node;
  }
  function select(values) {
    var node = document.createElement("select");
    values.forEach(function (item) {
      var option = el("option", item.label);
      option.value = item.value;
      node.appendChild(option);
    });
    return node;
  }
  function scoreValue(p) {
    return Number(p.audience_alignment_score || 0) * 6 +
      Number(p.sponsorship_fit_score || 0) * 6 +
      Number(p.budget_signal_score || 0) * 4 +
      Number(p.decision_maker_access_score || 0) * 4;
  }
  function scoreLabel(score, status) {
    if (status !== "verified") return "Unverified research";
    if (score >= 75) return "Strong fit";
    if (score >= 55) return "Promising";
    if (score >= 35) return "Nurture";
    return "Low current fit";
  }
  var form = document.createElement("form");
  var prospect = addField(form, "Prospect", select([]));
  prospect.required = true;
  var researchStatus = addField(form, "Research status", select([
    {value:"unresearched",label:"Unresearched"},
    {value:"researching",label:"Research in progress"},
    {value:"verified",label:"Verified against public evidence"},
    {value:"needs_review",label:"Needs review"}
  ]));
  var role = addField(form, "Relevant contact role", input("text", 160));
  role.placeholder = "e.g. Marketing Director / Partnerships Lead";
  var evidence = addField(form, "Public evidence URL", input("url", 500));
  evidence.placeholder = "https://company.example/partnerships";
  var audience = addField(form, "Audience alignment · 0–5", select([]));
  var sponsorship = addField(form, "Sponsorship relevance · 0–5", select([]));
  var budget = addField(form, "Budget / commercial signal · 0–5", select([]));
  var access = addField(form, "Decision-maker access · 0–5", select([]));
  [audience,sponsorship,budget,access].forEach(function (control) {
    for (var i = 0; i <= 5; i++) {
      var option = el("option", String(i) + (i === 0 ? " · no evidence yet" : ""));
      option.value = String(i);
      control.appendChild(option);
    }
  });
  var rationale = document.createElement("textarea");
  rationale.rows = 3; rationale.maxLength = 1500;
  rationale.placeholder = "Why is this organisation a relevant sponsor? Cite observable facts, not assumptions.";
  addField(form, "Evidence-based fit rationale", rationale);
  var nextAction = document.createElement("textarea");
  nextAction.rows = 2; nextAction.maxLength = 500;
  nextAction.placeholder = "e.g. Confirm the correct partnerships contact and current rate-card process.";
  addField(form, "Recommended next action", nextAction);
  var scoreLine = el("p", "Qualification score: not assessed", "status");
  scoreLine.setAttribute("aria-live", "polite");
  form.appendChild(scoreLine);
  var save = el("button", "Save research", "btn");
  save.type = "submit";
  form.appendChild(save);
  panel.appendChild(form);

  var status = el("p", "Checking admin session…", "status");
  status.setAttribute("role", "status");
  panel.appendChild(status);
  var listHeading = el("h4", "Research-ranked prospects");
  panel.appendChild(listHeading);
  var ranked = el("div");
  panel.appendChild(ranked);
  var after = document.getElementById("aa-prospects");
  if (after && after.parentNode) after.parentNode.insertBefore(panel, after);

  var prospects = [];
  function setForm(p) {
    researchStatus.value = p.research_status || "unresearched";
    role.value = p.contact_role || "";
    evidence.value = p.evidence_url || "";
    audience.value = String(p.audience_alignment_score || 0);
    sponsorship.value = String(p.sponsorship_fit_score || 0);
    budget.value = String(p.budget_signal_score || 0);
    access.value = String(p.decision_maker_access_score || 0);
    rationale.value = p.fit_rationale || "";
    nextAction.value = p.recommended_next_action || "";
    refreshScore();
  }
  function selectedProspect() {
    return prospects.find(function (p) { return p.id === prospect.value; });
  }
  function refreshScore() {
    var score = Number(audience.value) * 6 + Number(sponsorship.value) * 6 +
      Number(budget.value) * 4 + Number(access.value) * 4;
    scoreLine.textContent = "Qualification score: " + score + " / 100 · " +
      scoreLabel(score, researchStatus.value);
  }
  function renderRanked() {
    ranked.textContent = "";
    var rows = prospects.slice().sort(function (a,b) {
      return scoreValue(b) - scoreValue(a);
    });
    if (!rows.length) {
      ranked.appendChild(el("p", "No prospects are available yet. Add organisations in the existing prospect form first.", "muted"));
      return;
    }
    rows.forEach(function (p) {
      var score = scoreValue(p);
      var item = el("div", null, "aa-activity");
      var line = el("strong", p.business_name + " · " + score + "/100 · " + scoreLabel(score, p.research_status));
      item.appendChild(line);
      item.appendChild(el("p", (p.target_segment || "").replace(/_/g," ") + " · " + p.stage + " · " + (p.research_status || "unresearched"), "muted"));
      if (p.recommended_next_action) item.appendChild(el("p", "Next: " + p.recommended_next_action));
      if (p.research_verified_at) item.appendChild(el("small", "Last verified: " + new Date(p.research_verified_at).toLocaleDateString("en-GB"), "muted"));
      if (p.evidence_url && /^https?:\\/\\//i.test(p.evidence_url)) {
        var link = el("a", "Open evidence");
        link.href = p.evidence_url; link.target = "_blank"; link.rel = "noopener noreferrer";
        item.appendChild(link);
      }
      var edit = el("button", "Review this prospect", "btn-xs");
      edit.type = "button";
      edit.addEventListener("click", function () { prospect.value = p.id; setForm(p); form.scrollIntoView({behavior:"auto",block:"start"}); });
      item.appendChild(edit);
      ranked.appendChild(item);
    });
  }
  async function load() {
    status.textContent = "Loading prospect research…";
    var result = await sb.from("advertiser_prospects")
      .select("id,business_name,target_segment,stage,research_status,evidence_url,contact_role,fit_rationale,audience_alignment_score,sponsorship_fit_score,budget_signal_score,decision_maker_access_score,research_verified_at,recommended_next_action")
      .order("updated_at", {ascending:false}).limit(500);
    if (result.error) {
      status.textContent = /research_status|evidence_url|column|schema/i.test(result.error.message || "")
        ? "Apply supabase/migration-46-advertiser-prospect-intelligence.sql after migration 45 to enable research fields."
        : "Could not load prospect intelligence: " + result.error.message;
      return;
    }
    prospects = result.data || [];
    prospect.textContent = "";
    prospects.forEach(function (p) {
      var option = el("option", p.business_name);
      option.value = p.id;
      prospect.appendChild(option);
    });
    if (prospects.length) setForm(prospects[0]);
    else refreshScore();
    prospect.addEventListener("change", function () { var p = selectedProspect(); if (p) setForm(p); });
    renderRanked();
    status.textContent = "Prospect Intelligence ready · " + prospects.length + " prospects loaded. No outreach is sent or logged here.";
  }
  [audience,sponsorship,budget,access,researchStatus].forEach(function (control) {
    control.addEventListener("change", refreshScore);
  });
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    var p = selectedProspect();
    if (!p) { status.textContent = "Select a prospect first."; return; }
    if (researchStatus.value === "verified" && (!evidence.value.trim() || rationale.value.trim().length < 12)) {
      status.textContent = "Verified research needs a public evidence URL and a clear fit rationale (at least 12 characters).";
      return;
    }
    save.disabled = true;
    var patch = {
      research_status: researchStatus.value,
      contact_role: role.value.trim(),
      evidence_url: evidence.value.trim(),
      audience_alignment_score: Number(audience.value),
      sponsorship_fit_score: Number(sponsorship.value),
      budget_signal_score: Number(budget.value),
      decision_maker_access_score: Number(access.value),
      fit_rationale: rationale.value.trim(),
      recommended_next_action: nextAction.value.trim(),
      research_verified_at: researchStatus.value === "verified" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString()
    };
    var result = await sb.from("advertiser_prospects").update(patch).eq("id", p.id);
    save.disabled = false;
    if (result.error) { status.textContent = "Could not save research: " + result.error.message; return; }
    status.textContent = "Research saved for " + p.business_name + ". No prospect stage or outreach record was changed.";
    await load();
    prospect.value = p.id;
    var refreshed = selectedProspect();
    if (refreshed) setForm(refreshed);
  });
  RMS.session().then(function (session) {
    if (!session) { status.textContent = "Admin sign-in required."; form.querySelectorAll("input,select,textarea,button").forEach(function (n) { n.disabled = true; }); return; }
    load();
  }).catch(function () { status.textContent = "Could not verify the admin session."; });
})();