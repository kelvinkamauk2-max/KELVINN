(function () {
  "use strict";
  var root = document.getElementById("outreach-studio");
  if (!root || !window.RMS) return;
  var sb = RMS.init();
  var category = document.getElementById("os-category");
  var business = document.getElementById("os-business");
  var contact = document.getElementById("os-contact");
  var draft = document.getElementById("os-draft");
  var status = document.getElementById("os-status");
  var followups = document.getElementById("os-followups");

  var offers = {
    technology_fintech: {
      subject: "A potential technology and fintech sponsorship with IronTeal",
      angle: "technology and fintech reporting, digital services and the changing business environment in Kenya and East Africa",
      idea: "a clearly labelled sponsored briefing, a newsletter sponsorship placement or a time-bound display campaign"
    },
    business_professional: {
      subject: "Explore a business audience partnership with IronTeal",
      angle: "business conditions, entrepreneurship, professional services and practical economic developments",
      idea: "a clearly labelled company profile, a sponsored business briefing or a newsletter placement"
    },
    tourism_education_lifestyle: {
      subject: "Explore an education, tourism or lifestyle partnership with IronTeal",
      angle: "education, skills, travel, tourism and lifestyle developments relevant to Kenyan readers",
      idea: "a clearly labelled sponsored feature, an education or tourism briefing, or a newsletter placement"
    }
  };

  function makeDraft() {
    var name = business.value.trim() || "[Organisation]";
    var person = contact.value.trim() || "Marketing or Partnerships Team";
    var offer = offers[category.value] || offers.technology_fintech;
    var greeting = contact.value.trim() ? "Hello " + person + "," : "Hello " + person + ",";
    draft.value =
      "Subject: " + offer.subject + "\n\n" +
      greeting + "\n\n" +
      "I’m reaching out on behalf of IronTeal, an independent digital news and information platform focused on Kenya, East Africa and wider global developments.\n\n" +
      "We are building our founding group of direct commercial partners and thought " + name + " could be a relevant organisation to speak with, given our coverage of " + offer.angle + ".\n\n" +
      "We are at an early stage of growing our readership, so we do not present inflated audience figures or promise unverified reach. We would rather agree a focused campaign with clear deliverables and provide transparent reporting on what was delivered.\n\n" +
      "Possible starting points include " + offer.idea + ". We can share our media kit and discuss a small, clearly scoped pilot that fits your current marketing objectives.\n\n" +
      "Would you be open to a short introductory conversation?\n\n" +
      "Kind regards,\nIronTeal Partnerships\nhttps://ironteal.pages.dev/\nhttps://ironteal.pages.dev/media-kit.html";
    status.textContent = "Draft prepared for review. Nothing has been sent.";
  }

  document.getElementById("os-generate").addEventListener("click", makeDraft);
  document.getElementById("os-copy").addEventListener("click", async function () {
    if (!draft.value.trim()) makeDraft();
    try {
      await navigator.clipboard.writeText(draft.value);
      status.textContent = "Draft copied. It has not been sent.";
    } catch (e) {
      draft.focus(); draft.select();
      status.textContent = "Clipboard access was unavailable. Select and copy the draft manually; nothing has been sent.";
    }
  });

  async function loadFollowups() {
    if (!sb) { followups.textContent = "Supabase is not configured."; return; }
    var result = await sb.from("advertiser_prospects")
      .select("id,business_name,target_segment,stage,priority,next_follow_up_at,email,phone")
      .not("next_follow_up_at", "is", null)
      .order("next_follow_up_at", { ascending: true })
      .limit(100);
    if (result.error) { followups.textContent = "Could not load follow-ups: " + result.error.message; return; }
    var today = new Date(); today.setHours(0,0,0,0);
    var horizon = new Date(today); horizon.setDate(horizon.getDate() + 14);
    var rows = (result.data || []).filter(function (p) {
      var d = new Date(p.next_follow_up_at + "T00:00:00");
      return d <= horizon && !["customer","lost"].includes(p.stage);
    });
    followups.textContent = "";
    if (!rows.length) {
      var empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "No follow-ups due in the next 14 days. Set a date on a prospect to create a reminder.";
      followups.appendChild(empty); return;
    }
    rows.forEach(function (p) {
      var card = document.createElement("div");
      card.className = "aa-activity";
      var heading = document.createElement("strong");
      heading.textContent = p.business_name + " · " + p.next_follow_up_at;
      card.appendChild(heading);
      var meta = document.createElement("p");
      meta.className = "muted";
      meta.textContent = p.target_segment.replace(/_/g," ") + " · " + p.stage + " · " + p.priority + (p.email ? " · " + p.email : "");
      card.appendChild(meta);
      var select = document.createElement("button");
      select.type = "button"; select.className = "btn-xs"; select.textContent = "Prepare outreach draft";
      select.addEventListener("click", function () {
        category.value = p.target_segment;
        business.value = p.business_name;
        contact.value = "";
        makeDraft();
        root.scrollIntoView({behavior:"auto",block:"start"});
      });
      card.appendChild(select);
      followups.appendChild(card);
    });
  }

  RMS.session().then(function (session) {
    if (!session) { status.textContent = "Admin sign-in required."; followups.textContent = "Admin sign-in required."; return; }
    loadFollowups();
  }).catch(function () {
    status.textContent = "Could not verify the admin session.";
    followups.textContent = "Could not verify the admin session.";
  });
})();

// Load the isolated prospect-intelligence module on the Revenue Hub only.
(function () {
  var script = document.createElement("script");
  script.src = "advertiser-intelligence.js";
  script.async = true;
  document.body.appendChild(script);
})();
