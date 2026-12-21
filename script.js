// Your personal settings (sheet link, donate, subscribe) live in settings.js.

// Order of the filter buttons in "What I’m following".
var CATEGORY_ORDER = ["Football", "Technology", "Health", "Music", "Arts"];

// Every item the page has loaded (my stories, the sheet, headlines). Search and trends use it.
var POOL = [];
var STOPWORDS = ("the and with from that this have after over into their about says will what they more been were your than when just also " +
  "could would there which while before between against under onto still first other some most only back year years new news said make made take takes today week").split(" ");

// Saved stories, shown even when the sheet cannot be loaded.
var BACKUP = [
  {
    headline: "Nakuru County channels resources towards mental health",
    link: "https://www.kenyanews.go.ke/nakuru-county-channels-resources-towards-mental-health/",
    outlet: "Kenya News Agency", byline: "Esther Mwangi and IronTeal", date: "", category: "News", mine: true,
    summary: "Nakuru County is putting more money into preventing and treating mental illness. Governor Lee Kinyanjui said 55 community health workers have been trained with USAID’s Tujenge Jamii programme, and psychiatric units now run in all 14 level four and five hospitals.",
    topics: ["Public health", "County government"]
  },
  {
    headline: "Matiang’i reigns on Nakuru terror gangs",
    link: "https://www.kenyanews.go.ke/kasarani-ocpd-appointed-nakuru-commander-over-escalating-criminal-activities/",
    outlet: "Kenya News Agency", byline: "Jane Ngugi and IronTeal", date: "", category: "News", mine: true,
    summary: "Interior CS Fred Matiang’i replaced Nakuru’s police commander after a wave of gang killings and vowed to pursue the gangs and those who fund them. A special squad had arrested 128 suspects.",
    topics: ["Security", "Policing"]
  },
  {
    headline: "Nakuru moves to promote conference tourism",
    link: "https://www.kenyanews.go.ke/nakuru-moves-to-promote-conference-tourism/",
    outlet: "Kenya News Agency", byline: "Esther Mwangi and IronTeal", date: "", category: "News", mine: true,
    summary: "Nakuru County is investing in conference tourism to help the industry recover from Covid-19. Trade CEC Francis Mwangi announced preparations for the Love Festival in Naivasha, expected to draw over 13,000 participants.",
    topics: ["Tourism", "Business"]
  },
  {
    headline: "Proliferation of oral nicotine products enhancing access to minors",
    link: "https://www.kenyanews.go.ke/proliferation-of-oral-nicotine-products-enhancing-access-to-minors/",
    outlet: "Kenya News Agency", byline: "Anne Mwale and IronTeal", date: "", category: "News", mine: true,
    summary: "Health experts warned that oral nicotine products are easy for school children and young people to get. Dr Joy Mugambi of Nakuru County’s Department of Health spoke at the launch of the county’s anti-tobacco campaign.",
    topics: ["Public health", "Youth"]
  }
];

// ===== Helpers =====
function el(tag, cls, text) {
  var n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}
function safeUrl(u) {
  u = (u || "").trim();
  return /^https?:\/\//i.test(u) ? u : "";
}
function formatMonth(d) {
  var m = /^(\d{4})-(0[1-9]|1[0-2])(-\d{2})?$/.exec((d || "").trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleString("en-GB", { month: "long", year: "numeric" });
}

function formatDate(d) {
  d = (d || "").trim();
  var m = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(d);
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
      .toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }
  return formatMonth(d);
}

// Reads CSV text, including quoted cells that contain commas or line breaks.
function parseCSV(text) {
  text = String(text || "").replace(/^\uFEFF/, "");
  var rows = [], row = [], field = "", quoted = false, i, ch;
  for (i = 0; i < text.length; i++) {
    ch = text.charAt(i);
    if (quoted) {
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') { field += '"'; i++; } else { quoted = false; }
      } else { field += ch; }
    } else if (ch === '"') { quoted = true; }
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text.charAt(i + 1) === "\n") i++;
      row.push(field); field = ""; rows.push(row); row = [];
    } else { field += ch; }
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function itemsFromRows(rows) {
  if (!rows.length) return [];
  var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
  var out = [];
  rows.slice(1).forEach(function (r) {
    var o = {};
    head.forEach(function (h, i) { o[h] = (r[i] || "").trim(); });
    if (!o.headline) return;
    out.push({
      headline: o.headline,
      link: safeUrl(o.link),
      outlet: o.outlet || "",
      byline: o.byline || "",
      date: o.date || "",
      summary: o.summary || "",
      topics: (o.topics || "").split(/[,;]/).map(function (t) { return t.trim(); }).filter(Boolean),
      category: o.category || "News",
      mine: /^(yes|y|true|1|mine)$/i.test(o.mine || ""),
      take: o.take || ""
    });
  });
  return out;
}

// Dated items first (newest first), undated items after, in sheet order.
function sortItems(list) {
  var dated = list.filter(function (x) { return formatMonth(x.date); });
  var undated = list.filter(function (x) { return !formatMonth(x.date); });
  dated.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  return dated.concat(undated);
}

// ===== Rendering =====
function storyBlock(s) {
  var art = el("article", "story");
  var side = el("div", "side");
  if (s.byline) {
    var by = el("p"); by.appendChild(el("strong", "", "By " + s.byline)); side.appendChild(by);
  }
  var line = [s.outlet, s.category].filter(Boolean).join(" · ");
  if (line) side.appendChild(el("p", "", line));
  var month = formatDate(s.date);
  if (month) { var p = el("p"); var t = el("time", "", month); t.setAttribute("datetime", s.date); p.appendChild(t); side.appendChild(p); }

  var main = el("div");
  var kick = s.topics.length ? s.topics[0] : s.category;
  if (kick) main.appendChild(el("p", "kicker", kick));
  var h = el("h3");
  if (s.link) {
    var a = el("a", "", s.headline); a.href = s.link; a.target = "_blank"; a.rel = "noopener"; h.appendChild(a);
  } else { h.textContent = s.headline; }
  main.appendChild(h);
  if (s.summary) main.appendChild(el("p", "sum", s.summary));
  if (s.topics.length) {
    var tags = el("ul", "tags");
    s.topics.forEach(function (x) { tags.appendChild(el("li", "", x)); });
    main.appendChild(tags);
  }
  if (s.link) {
    var read = el("a", "read", "Read the full story"); read.href = s.link; read.target = "_blank"; read.rel = "noopener"; main.appendChild(read);
  }
  art.appendChild(side); art.appendChild(main);
  return art;
}

function newsBlock(s) {
  var art = el("article", "item");
  if (s.category) art.appendChild(el("p", "kicker", s.category));
  var h = el("h3");
  if (s.link) {
    var a = el("a", "", s.headline); a.href = s.link; a.target = "_blank"; a.rel = "noopener"; h.appendChild(a);
  } else { h.textContent = s.headline; }
  art.appendChild(h);
  var meta = el("p", "meta");
  var parts = [s.outlet, s.category, s.via ? "via " + s.via : ""];
  meta.appendChild(document.createTextNode(parts.filter(Boolean).join(" · ")));
  var month = formatDate(s.date);
  if (month) {
    meta.appendChild(document.createTextNode(" · "));
    var t = el("time", "", month); t.setAttribute("datetime", s.date); meta.appendChild(t);
  }
  art.appendChild(meta);
  if (s.summary) art.appendChild(el("p", "sum", s.summary));
  if (s.take) {
    var take = el("p", "take");
    take.appendChild(el("strong", "", "My take: "));
    take.appendChild(document.createTextNode(s.take));
    art.appendChild(take);
  }
  return art;
}

// Draws a list with category filter buttons.
function section(listId, chipsId, items, block, emptyText, limit) {
  var listEl = document.getElementById(listId);
  var chipsEl = document.getElementById(chipsId);
  if (!listEl) return;
  var active = "All";

  function draw() {
    listEl.textContent = "";
    var shown = items.filter(function (x) { return active === "All" || x.category === active; });
    if (limit && active === "All") {
      var counts = {};
      shown = shown.filter(function (x) {
        counts[x.category] = (counts[x.category] || 0) + 1;
        return counts[x.category] <= limit;
      });
    }
    if (!shown.length) { listEl.appendChild(el("p", "empty", emptyText)); return; }
    shown.forEach(function (x) { listEl.appendChild(block(x)); });
  }
  function chips() {
    if (!chipsEl) return;
    chipsEl.textContent = "";
    var found = [];
    items.forEach(function (x) { if (found.indexOf(x.category) < 0) found.push(x.category); });
    found.sort(function (a, b) {
      var ia = CATEGORY_ORDER.indexOf(a), ib = CATEGORY_ORDER.indexOf(b);
      if (ia < 0) ia = 99;
      if (ib < 0) ib = 99;
      return ia - ib || (a < b ? -1 : a > b ? 1 : 0);
    });
    var cats = ["All"].concat(found);
    if (cats.length < 3) return; // no need for buttons with one category
    cats.forEach(function (c) {
      var b = el("button", "chip", c);
      b.type = "button";
      b.setAttribute("aria-pressed", c === active ? "true" : "false");
      b.addEventListener("click", function () { active = c; chips(); draw(); });
      chipsEl.appendChild(b);
    });
  }
  chips(); draw();
}

// ===== Search and trends =====
function drawNews(items) {
  section("news-list", "news-chips", sortItems(items), newsBlock,
    "This section fills automatically once the daily update has run.", 4);
}

function renderTrends(items) {
  var box = document.getElementById("trending");
  var list = document.getElementById("trending-list");
  if (!box || !list) return;
  var since = Date.now() - 3 * 86400000, count = {};
  items.forEach(function (x) {
    if (x.mine) return;
    var t = Date.parse(x.date);
    if (!isNaN(t) && t < since) return;
    var seen = {};
    (String(x.headline).toLowerCase().match(/[a-z][a-z']{3,}/g) || []).forEach(function (w) {
      if (STOPWORDS.indexOf(w) < 0 && !seen[w]) { seen[w] = 1; count[w] = (count[w] || 0) + 1; }
    });
  });
  var top = Object.keys(count).filter(function (w) { return count[w] > 1; })
    .sort(function (a, b) { return count[b] - count[a] || (a < b ? -1 : 1); }).slice(0, 10);
  if (!top.length) return;
  list.textContent = "";
  top.forEach(function (w) {
    var b = el("button", "trend", w);
    b.type = "button";
    b.addEventListener("click", function () {
      var input = document.getElementById("search-input");
      if (input) input.value = w;
      runSearch(w);
    });
    list.appendChild(b);
  });
  box.hidden = false;
}

function renderTicker(items) {
  var box = document.getElementById("hero-ticker");
  var track = document.getElementById("tick-track");
  if (!box || !track) return;
  var seen = {}, picked = [];
  sortItems(items || []).forEach(function (x) {
    var h = String(x.headline || "").trim();
    if (!h || seen[h]) return;
    seen[h] = 1;
    if (picked.length < 8) picked.push(x);
  });
  if (picked.length < 3) return;
  track.textContent = "";
  for (var copy = 0; copy < 2; copy++) {
    var group = el("div", "tick-group");
    if (copy) group.setAttribute("aria-hidden", "true");
    picked.forEach(function (x) {
      var link = String(x.link || "").trim();
      var item;
      if (link) {
        item = el("a", "tick-item", String(x.headline).trim());
        item.href = link;
        item.title = String(x.headline).trim();
        if (/^https?:/i.test(link)) { item.target = "_blank"; item.rel = "noopener"; }
      } else {
        item = el("span", "tick-item", String(x.headline).trim());
      }
      var outlet = String(x.outlet || "").trim();
      if (outlet) item.appendChild(el("em", "", outlet));
      group.appendChild(item);
    });
    track.appendChild(group);
  }
  box.hidden = false;
}

var archiveLoaded = false;function loadRecentArchive() {
  if (archiveLoaded || typeof fetch !== "function") return Promise.resolve();
  archiveLoaded = true;
  var base = NEWS_URL.replace(/news\.json$/, "archive/");
  return fetchText(base + "index.json").then(function (t) { return JSON.parse(t); }).then(function (idx) {
    var days = (idx && Array.isArray(idx.days) ? idx.days : []).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }).slice(0, 7);
    return Promise.all(days.map(function (d) {
      return fetchText(base + d + ".json").then(function (t) { return itemsFromFeed(JSON.parse(t)); }).catch(function () { return []; });
    }));
  }).then(function (lists) { POOL = mergeUnique([POOL].concat(lists)); }).catch(function () {});
}

function runSearch(q) {
  q = String(q || "").trim().toLowerCase();
  var status = document.getElementById("search-status");
  var clear = document.getElementById("search-clear");
  if (clear) clear.hidden = !q;
  if (q.length < 2) {
    if (status) status.textContent = "";
    drawNews(POOL.filter(function (x) { return !x.mine; }));
    return;
  }
  if (status) status.textContent = "Searching...";
  loadRecentArchive().then(function () {
    var hits = POOL.filter(function (x) {
      return !x.mine && [x.headline, x.summary, x.outlet, x.category].join(" ").toLowerCase().indexOf(q) > -1;
    }).slice(0, 60);
    if (status) status.textContent = hits.length + " result" + (hits.length === 1 ? "" : "s") + " for “" + q + "” (this week's headlines)";
    section("news-list", "news-chips", sortItems(hits), newsBlock, "No headlines match “" + q + "”.");
  });
}

function initSearch() {
  var form = document.getElementById("search-form");
  var input = document.getElementById("search-input");
  var clear = document.getElementById("search-clear");
  if (form && input) form.addEventListener("submit", function (e) { e.preventDefault(); runSearch(input.value); });
  if (clear && input) clear.addEventListener("click", function () { input.value = ""; runSearch(""); });
}

function showAll(items, loaded) {
  var mine = sortItems(items.filter(function (x) { return x.mine; }));
  var news = sortItems(items.filter(function (x) { return !x.mine; }));
  section("stories", "work-chips", mine, storyBlock, "No stories to show yet.");
  section("news-list", "news-chips", news, newsBlock,
    loaded ? "No headlines yet. They appear here after the first daily update."
           : "This section fills automatically once the daily update has run.", 4);
}

// ===== Loading =====
function fetchText(url) {
  var sep = url.indexOf("?") > -1 ? "&" : "?";
  return fetch(url + sep + "cb=" + Date.now()).then(function (r) {
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.text();
  });
}

function itemsFromFeed(feed) {
  if (!feed || !Array.isArray(feed.items)) return [];
  return feed.items.filter(function (i) { return i && i.headline; }).map(function (i) {
    return {
      headline: String(i.headline), link: safeUrl(i.link), outlet: String(i.outlet || ""),
      byline: "", date: String(i.date || ""), summary: String(i.summary || ""),
      topics: [], category: String(i.category || "News"), mine: false, take: "", via: String(i.via || "")
    };
  });
}

// Joins the lists. If two items share a link, they become one, and empty fields are filled
// from the other copy (so a sheet row can add "My take" to a BBC headline).
function mergeUnique(lists) {
  var byLink = {}, out = [];
  lists.forEach(function (list) {
    list.forEach(function (x) {
      if (x.link && byLink[x.link]) {
        var first = byLink[x.link];
        ["outlet", "summary", "date", "byline", "take"].forEach(function (k) {
          if (!first[k] && x[k]) first[k] = x[k];
        });
        if (first.category === "News" && x.category && x.category !== "News") first.category = x.category;
        if (!first.topics.length && x.topics.length) first.topics = x.topics;
        return;
      }
      if (x.link) byLink[x.link] = x;
      out.push(x);
    });
  });
  return out;
}

// ===== Tips and donations =====
function copyText(text, btn) {
  function done() {
    var old = btn.textContent;
    btn.textContent = "Copied";
    setTimeout(function () { btn.textContent = old; }, 1500);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () {});
  } else {
    var t = document.createElement("textarea");
    t.value = text; document.body.appendChild(t); t.select();
    try { document.execCommand("copy"); done(); } catch (e) {}
    document.body.removeChild(t);
  }
}

// rows: [label, value, canCopy]. Empty values are skipped.
function payCard(title, rows) {
  rows = rows.filter(function (r) { return r[1]; });
  if (!rows.length) return null;
  var card = el("div", "pay");
  card.appendChild(el("h3", "", title));
  var dl = el("dl");
  rows.forEach(function (r) {
    var row = el("div", "row");
    row.appendChild(el("dt", "", r[0]));
    var dd = el("dd");
    dd.appendChild(document.createTextNode(r[1]));
    if (r[2]) {
      var b = el("button", "copy", "Copy");
      b.type = "button";
      b.setAttribute("aria-label", "Copy " + r[0]);
      b.addEventListener("click", function () { copyText(r[1], b); });
      dd.appendChild(b);
    }
    row.appendChild(dd);
    dl.appendChild(row);
  });
  card.appendChild(dl);
  return card;
}

function renderDonate() {
  var box = document.getElementById("donate-options");
  var section = document.getElementById("support");
  var navLink = document.getElementById("nav-support");
  if (!box || !section) return;
  var cards = [];

  function tokens(html) {
    var t = el("p", "pay-tokens");
    t.innerHTML = html;
    return t;
  }

  var pp = safeUrl(DONATE.paypal);
  if (pp) {
    var c1 = el("div", "pay");
    c1.appendChild(el("h3", "", "PayPal"));
    c1.appendChild(tokens('<span class="pay-token pp">PayPal</span>'));
    c1.appendChild(el("p", "", "Pay with your PayPal balance or a linked bank account, from anywhere."));
    var a = el("a", "btn", "Tip with PayPal");
    a.href = pp; a.target = "_blank"; a.rel = "noopener";
    c1.appendChild(a);
    cards.push(c1);

    var c2 = el("div", "pay");
    c2.appendChild(el("h3", "", "Visa and Mastercard"));
    c2.appendChild(tokens('<span class="pay-token visa">VISA</span><span class="pay-token mc">Mastercard</span>'));
    c2.appendChild(el("p", "", "Card donations go through PayPal's secure checkout. Your card number never touches this site."));
    var b = el("a", "btn", "Donate by card");
    b.href = pp; b.target = "_blank"; b.rel = "noopener";
    c2.appendChild(b);
    cards.push(c2);
  }

  var m = DONATE.mpesa || {};
  var mp = payCard("M-Pesa", [
    ["Name", m.name, false],
    ["Send money to", m.phone, true],
    ["Till number", m.till, true],
    ["Paybill number", m.paybill, true],
    ["Account number", m.account, true]
  ]);
  if (mp) cards.push(mp);

  if (!cards.length) return;
  cards.forEach(function (c) { box.appendChild(c); });
  section.hidden = false;
  if (navLink) navLink.hidden = false;
  var hd = document.getElementById("hero-donate");
  if (hd) hd.hidden = false;
}

// ===== Services, advertising, about, testimonials, social =====
var DEFAULT_SERVICES = [
  { title: "News and feature writing", text: "Accurate, readable reporting and longer features on county affairs, health, business and public life.", price: "" },
  { title: "Press releases and PR", text: "Clear press releases, media pitches and statements that journalists actually read.", price: "" },
  { title: "Social media management", text: "Regular posts, captions and community replies for hotels, restaurants and tourism brands.", price: "" },
  { title: "Content writing", text: "Website copy, blog posts and newsletters in your brand's voice.", price: "" }
];

function contactInfo() {
  var c = typeof CONTACT !== "undefined" && CONTACT ? CONTACT : {};
  return { email: c.email || "kelvinkamauk2@gmail.com", whatsapp: c.whatsapp || "254740018924" };
}

function quoteButtons(topic) {
  var c = contactInfo();
  var row = el("div", "btns");
  var wa = el("a", "btn", "WhatsApp");
  wa.href = "https://wa.me/" + c.whatsapp + "?text=" + encodeURIComponent("Hello IronTeal, I'd like a quote for: " + topic);
  wa.target = "_blank"; wa.rel = "noopener";
  var mail = el("a", "btn alt", "Email");
  mail.href = "mailto:" + c.email + "?subject=" + encodeURIComponent("Quote request: " + topic);
  row.appendChild(wa); row.appendChild(mail);
  return row;
}

function offerCard(o) {
  var card = el("div", "pay");
  card.appendChild(el("h3", "", o.title));
  if (o.text) card.appendChild(el("p", "", o.text));
  card.appendChild(el("p", "price", o.price ? o.price : "Request a quote"));
  card.appendChild(quoteButtons(o.title));
  return card;
}

function renderBusiness() {
  var services = typeof SERVICES !== "undefined" && Array.isArray(SERVICES) ? SERVICES : DEFAULT_SERVICES;
  var sBox = document.getElementById("services-list");
  var sSection = document.getElementById("services");
  if (sBox) services.forEach(function (o) { if (o && o.title) sBox.appendChild(offerCard(o)); });
  if (sSection) sSection.hidden = !services.some(function(o){return o && o.title;});

  var adv = typeof ADVERTISE !== "undefined" ? ADVERTISE : null;
  var aBox = document.getElementById("advertise-list");
  var aSec = document.getElementById("advertise");
  if (adv && Array.isArray(adv.options) && adv.options.length && aBox && aSec) {
    var intro = document.getElementById("advertise-intro");
    if (intro && adv.intro) intro.textContent = adv.intro;
    adv.options.forEach(function (o) { if (o && o.title) aBox.appendChild(offerCard(o)); });
    aSec.hidden = false;
  }

  var sp = typeof SPONSOR !== "undefined" ? SPONSOR : null;
  var slot = document.getElementById("sponsor-slot");
  if (sp && slot && sp.message && safeUrl(sp.link)) {
    slot.appendChild(el("span", "label", "Sponsored" + (sp.name ? " · " + sp.name : "")));
    var a = el("a", "", sp.message);
    a.href = safeUrl(sp.link); a.target = "_blank"; a.rel = "sponsored noopener";
    slot.appendChild(a);
    slot.hidden = false;
  }

  var ab = typeof ABOUT !== "undefined" ? ABOUT : null;
  var abSec = document.getElementById("about");
  var abBox = document.getElementById("about-box");
  if (ab && ab.bio && abSec && abBox) {
    abBox.appendChild(el("p", "about-bio", ab.bio));
    var facts = [["Press accreditation", ab.pressCard], ["Education", ab.education], ["Languages", ab.languages]]
      .filter(function (f) { return f[1]; });
    if (facts.length) {
      var card = el("div", "pay");
      var dl = el("dl");
      facts.forEach(function (f) {
        var row = el("div", "row");
        row.appendChild(el("dt", "", f[0]));
        row.appendChild(el("dd", "", f[1]));
        dl.appendChild(row);
      });
      card.appendChild(dl);
      abBox.appendChild(card);
    }
    abSec.hidden = false;
  }

  var tm = typeof TESTIMONIALS !== "undefined" && Array.isArray(TESTIMONIALS) ? TESTIMONIALS : [];
  var tBox = document.getElementById("testimonials-list");
  var tSec = document.getElementById("testimonials");
  var shown = 0;
  if (tBox && tSec) {
    tm.forEach(function (t) {
      if (!t || !t.quote) return;
      var q = el("blockquote", "quote");
      q.appendChild(el("p", "", "“" + t.quote + "”"));
      var who = [t.name, t.role].filter(Boolean).join(", ");
      if (who) q.appendChild(el("cite", "", who));
      tBox.appendChild(q);
      shown++;
    });
    if (shown) tSec.hidden = false;
  }

  var contact = typeof CONTACT !== "undefined" ? CONTACT : {};
  var contactEmail = document.getElementById("contact-email");
  var contactEmailButton = document.getElementById("contact-email-button");
  if (contactEmail) { contactEmail.textContent = contact.email || ""; contactEmail.hidden = !contact.email; if (contact.email) contactEmail.href = "mailto:" + contact.email + "?subject=Project%20enquiry"; }
  if (contactEmailButton) { contactEmailButton.hidden = !contact.email; if (contact.email) contactEmailButton.href = "mailto:" + contact.email + "?subject=Project%20enquiry"; }
  var contactWhatsApp = document.getElementById("contact-whatsapp");
  var waNumber = String(contact.whatsapp || "").replace(/[^0-9]/g, "");
  if (contactWhatsApp) { contactWhatsApp.hidden = !waNumber; if (waNumber) contactWhatsApp.href = "https://wa.me/" + waNumber; }
  var phoneRow = document.getElementById("contact-phone-row"), phoneLink = document.getElementById("contact-phone");
  if (phoneRow && phoneLink) { phoneRow.hidden = !waNumber; if (waNumber) { phoneLink.textContent = waNumber; phoneLink.href = "tel:+" + waNumber; } }
  var so = typeof SOCIAL !== "undefined" ? SOCIAL : null;
  var soBox = document.getElementById("social-links");
  var soCol = document.getElementById("social-col");
  if (so && soBox && soCol) {
    var names = { x: "X", linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok" };
    var count = 0;
    Object.keys(names).forEach(function (k) {
      var u = safeUrl(so[k]);
      if (!u) return;
      var l = el("a", "", names[k]);
      l.href = u; l.target = "_blank"; l.rel = "noopener";
      soBox.appendChild(l);
      count++;
    });
    if (count) soCol.hidden = false;
  }
}

// ===== Newsroom (Django site) =====
function renderNewsroom() {
  var cfg = typeof NEWSROOM !== "undefined" && NEWSROOM ? NEWSROOM : null;
  var base = cfg ? safeUrl(cfg.url).replace(/\/+$/, "") : "";
  var sec = document.getElementById("newsroom");
  if (!base || !sec) return;
  var nav = document.getElementById("nav-newsroom");
  if (nav) { nav.href = base; nav.hidden = false; }
  var all = document.getElementById("newsroom-all");
  if (all) { all.href = base; all.target = "_blank"; all.rel = "noopener"; }

  fetchText(base + "/api/latest/").then(function (t) { return JSON.parse(t); }).then(function (d) {
    var items = (d && Array.isArray(d.articles) ? d.articles : []).filter(function (a) { return a && a.title && safeUrl(a.url); }).map(function (a) {
      return {
        headline: String(a.title), link: safeUrl(a.url), summary: String(a.summary || ""),
        outlet: "By " + String(a.author || "a contributor") + (a.outlet ? ", " + String(a.outlet) : ""),
        category: String(a.category || ""), date: String(a.date || ""), topics: [], mine: false, take: ""
      };
    });
    if (!items.length) return;
    section("newsroom-list", "newsroom-chips", items, newsBlock, "");
    sec.hidden = false;
  }).catch(function () {});
}

// ===== Log in and sign up links =====
// These point to wherever your accounts live (a newsroom site or a membership service). Set them in settings.js.
function renderAccounts() {
  var a = typeof ACCOUNTS !== "undefined" && ACCOUNTS ? ACCOUNTS : {};
  var box = document.getElementById("account-links");
  var login = document.getElementById("login-link");
  var signup = document.getElementById("signup-link");
  var sep = document.getElementById("account-sep");
  var page = function (u) { u = (u || "").trim(); return /^[\w.-]+\.html$/.test(u) ? u : safeUrl(u); };
  var l = page(a.login), s = page(a.signup);
  if (!box || !login || !signup || (!l && !s)) return;
  login.hidden = !l; if (l) { login.href = l; login.rel = "noopener"; }
  signup.hidden = !s; if (s) { signup.href = s; signup.rel = "noopener"; }
  if (sep) sep.hidden = !(l && s);
  box.hidden = false;

  // Signed-in members and staff get Account / Log out instead.
  function swap(tries) {
    var sb = typeof RMS !== "undefined" ? RMS.init() : null;
    if (!sb) {
      if (tries > 0) setTimeout(function () { swap(tries - 1); }, 150);
      return;
    }
    sb.auth.getSession().then(function (r) {
      if (!(r.data && r.data.session)) return;
      login.hidden = true;
      signup.hidden = true;
      if (sep) sep.hidden = true;
      box.textContent = "";
      var acc = document.createElement("a");
      acc.href = "account.html";
      acc.textContent = "Account";
      var out = document.createElement("a");
      out.href = "#";
      out.textContent = "Log out";
      out.addEventListener("click", function (e) { e.preventDefault(); RMS.logout(); });
      box.appendChild(acc);
      box.appendChild(document.createTextNode(" · "));
      box.appendChild(out);
    });
  }
  swap(40);
}

// ===== Subscribe =====
function renderSubscribe() {
  var box = document.getElementById("subscribe-box");
  var section = document.getElementById("subscribe");
  if (!box || !section || typeof SUBSCRIBE === "undefined") return;
  var action = safeUrl(SUBSCRIBE.action);
  var link = safeUrl(SUBSCRIBE.link);
  if (!action && !link) return;

  var supabaseMode = SUBSCRIBE.mode === "supabase" && window.SUPABASE_URL && window.SUPABASE_ANON_KEY;
  if (supabaseMode) {
    var sbForm = el("form", "sub-form");
    var sbInput = el("input", "email");
    sbInput.type = "email"; sbInput.name = "email"; sbInput.required = true;
    sbInput.placeholder = "Your email address";
    sbInput.setAttribute("aria-label", "Your email address");
    var sbBtn = el("button", "btn", "Subscribe");
    sbBtn.type = "submit";
    var sbNote = el("p", "sub-thanks", "");
    sbNote.setAttribute("role", "status");
    sbNote.hidden = true;
    sbForm.appendChild(sbInput); sbForm.appendChild(sbBtn);
    sbForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var email = sbInput.value.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        sbNote.textContent = "That email address doesn't look right.";
        sbNote.hidden = false;
        return;
      }
      sbBtn.disabled = true;
      sbNote.hidden = false;
      sbNote.textContent = "Subscribing…";
      fetch(String(window.SUPABASE_URL).replace(/\/+$/, "") + "/rest/v1/newsletter_subscribers", {
        method: "POST",
        headers: {
          apikey: window.SUPABASE_ANON_KEY,
          Authorization: "Bearer " + window.SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
          Prefer: "return=minimal"
        },
        body: JSON.stringify({ email: email, source: "website" })
      }).then(function (r) {
        sbBtn.disabled = false;
        if (r.ok) {
          sbForm.reset();
          sbNote.textContent = "Thanks — you're on the list. The next daily digest will reach your inbox.";
        } else if (r.status === 409) {
          sbNote.textContent = "You're already subscribed — no action needed.";
        } else {
          sbNote.textContent = "Could not subscribe right now. Please try again later.";
        }
      }).catch(function () {
        sbBtn.disabled = false;
        sbNote.textContent = "Could not subscribe right now. Please try again later.";
      });
    });
    box.appendChild(sbForm);
    box.appendChild(sbNote);
  }

  if (action) {
    var form = el("form", "sub-form");
    form.method = "post"; form.action = action; form.target = "sub-frame";
    var frame = el("iframe");
    frame.name = "sub-frame"; frame.title = "Subscription response"; frame.hidden = true;
    var thanks = el("p", "sub-thanks", "Thanks! Check your inbox for a confirmation email and click the link in it. If you don't see it in a few minutes, look in your spam folder.");
    thanks.setAttribute("role", "status"); thanks.hidden = true;
    form.addEventListener("submit", function () {
      setTimeout(function () { form.hidden = true; thanks.hidden = false; }, 400);
    });
    var extra = SUBSCRIBE.extra || {};
    Object.keys(extra).forEach(function (k) {
      var h = el("input"); h.type = "hidden"; h.name = k; h.value = String(extra[k]);
      form.appendChild(h);
    });
    var input = el("input", "email");
    input.type = "email"; input.name = SUBSCRIBE.field || "email"; input.required = true;
    input.placeholder = "Your email address";
    input.setAttribute("aria-label", "Your email address");
    var btn = el("button", "btn", "Subscribe");
    btn.type = "submit";
    form.appendChild(input); form.appendChild(btn);
    box.appendChild(form);
    box.appendChild(thanks);
    box.appendChild(frame);
  }
  if (link) {
    var a = el("a", (action || supabaseMode) ? "alt-link" : "btn",
      (action || supabaseMode) ? "Or open the full newsletter page" : "Subscribe");
    a.href = link; a.target = "_blank"; a.rel = "noopener";
    box.appendChild(a);
  }
  box.appendChild(el("p", "sub-note", "I'll use your email only to send this newsletter. You can unsubscribe at any time."));
  section.hidden = false;
  var nav = document.getElementById("nav-subscribe");
  if (nav) nav.hidden = false;
  var hero = document.getElementById("hero-subscribe");
  if (hero) hero.hidden = false;
}

// ===== Archive of past days =====
function dayLabel(d) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  var dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  var text = dt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (dt.getTime() === today) return "Today · " + text;
  if (dt.getTime() === today - 86400000) return "Yesterday · " + text;
  return text;
}

function loadArchive() {
  var archiveEl = document.getElementById("archive");
  var select = document.getElementById("archive-date");
  if (!archiveEl || !select) return;
  var base = NEWS_URL.replace(/news\.json$/, "archive/");

  fetchText(base + "index.json").then(function (t) { return JSON.parse(t); }).then(function (idx) {
    var days = (idx && Array.isArray(idx.days) ? idx.days : []).filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); });
    if (!days.length) return;

    var chosen = days[0];
    days.forEach(function (d) {
      var o = el("option", "", dayLabel(d));
      o.value = d;
      select.appendChild(o);
      if (dayLabel(d).indexOf("Yesterday") === 0) chosen = d;
    });
    select.value = chosen;
    archiveEl.hidden = false;
    var nav = document.getElementById("nav-archive");
    if (nav) nav.hidden = false;

    function show(d) {
      fetchText(base + d + ".json").then(function (t) { return JSON.parse(t); }).then(function (data) {
        section("archive-list", "archive-chips", sortItems(itemsFromFeed(data)), newsBlock, "No headlines were saved for this day.");
      }).catch(function () {
        var list = document.getElementById("archive-list");
        if (list) { list.textContent = ""; list.appendChild(el("p", "empty", "Couldn't load that day. Please try again.")); }
      });
    }
    select.addEventListener("change", function () { show(select.value); });
    show(chosen);
  }).catch(function () {});
}

// ===== Start =====
(function start() {
  var status = document.getElementById("status");
  var updated = document.getElementById("news-updated");
  var today = document.getElementById("today");
  if (today) today.textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  renderDonate();
  if (window.IronSettings && IronSettings.ready) {
    IronSettings.ready.then(function () {
      var box = document.getElementById("donate-options");
      if (box) box.textContent = "";
      ["services-list","advertise-list","sponsor-slot","about-box","social-links"].forEach(function(id) {
        var node = document.getElementById(id);
        if (node) node.textContent = "";
      });
      ["advertise","about","testimonials","social-col"].forEach(function(id) {
        var node = document.getElementById(id);
        if (node) node.hidden = true;
      });
      renderDonate();
      renderBusiness();
    });
  }
  renderSubscribe();
  renderBusiness();
  showAll(BACKUP.slice(), false);
  if (typeof fetch !== "function") return;
  loadArchive();
  renderNewsroom();
  renderAccounts();
  initSearch();

  var sheetP = SHEET_URL
    ? fetchText(SHEET_URL).then(function (t) { return itemsFromRows(parseCSV(t)); }).catch(function () { return null; })
    : Promise.resolve([]);
  var feedP = fetchText(NEWS_URL).then(function (t) { return JSON.parse(t); }).catch(function () { return null; });

  Promise.all([sheetP, feedP]).then(function (r) {
    var sheetItems = r[0], feed = r[1];
    var all = mergeUnique([sheetItems || [], BACKUP, itemsFromFeed(feed)]);
    POOL = all;
    showAll(all, feed !== null);
    renderTrends(all);
    renderTicker(all);

    if (status && sheetItems === null) {
      status.textContent = "Couldn't load the Google Sheet, so only saved stories and daily headlines are shown.";
    }
    if (updated && feed && feed.updated) {
      var d = new Date(feed.updated);
      if (!isNaN(d.getTime())) {
        updated.textContent = "Headlines updated " + d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) + ".";
      }
    }
  });
})();
