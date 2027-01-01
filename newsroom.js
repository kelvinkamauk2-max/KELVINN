// Newsroom page: combines the external headline feed with published IronTeal CMS stories.
// All data access is read-only; filters and counts operate on the combined public feed.
(function () {
  var CATS = ["World", "Kenya", "Business", "Technology", "Football", "Health", "Music", "Arts", "People & Personalities"];
  var STOP = ("the and with from that this have after over into their about says will what they more been were your than when just also " +
    "could would there which while before between against under onto still first other some most only back year years new news said make made take takes today week").split(" ");
  var items = [];
  var coverCredits = {};
  var state = { q: "", cat: "All", outlet: "", when: "", sort: "newest" };
  var chipEls = {};

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function safeUrl(u) { u = String(u || "").trim(); return /^https?:\/\//i.test(u) ? u : ""; }
  function getJSON(url) {
    return fetch(url + (url.indexOf("?") > -1 ? "&" : "?") + "cb=" + Date.now()).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }
  function loadCoverCredits() {
    return fetch("covers.json?cb=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("Cover credits unavailable"); return r.json(); })
      .then(function (data) { if (data && typeof data === "object" && !Array.isArray(data)) coverCredits = data; })
      .catch(function () {});
  }
  function appendCoverCredit(card, id) {
    var entry = coverCredits["story-" + id];
    if (!entry || !entry.provider) return;
    var line = el("p", "photo-credit");
    function add(label, href) {
      if (!href || !/^https:\/\//i.test(href)) { line.appendChild(document.createTextNode(label)); return; }
      var a = el("a", "", label); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; line.appendChild(a);
    }
    line.appendChild(document.createTextNode("Photo: "));
    if (entry.creator) add(entry.creator, entry.creator_url || "");
    if (entry.provider) {
      if (entry.creator) line.appendChild(document.createTextNode(" · "));
      add(entry.provider, entry.author_supplied ? "" : entry.landing || "");
    }
    if (entry.license) {
      if (entry.creator || entry.provider) line.appendChild(document.createTextNode(" · "));
      add(entry.license, entry.license_url || "");
    }
    if (entry.attribution) line.appendChild(document.createTextNode(" · " + entry.attribution));
    card.appendChild(line);
  }

  function loadPublishedStories() {
    if (!window.RMS || typeof window.RMS.init !== "function") return Promise.resolve([]);
    var sb = window.RMS.init();
    if (!sb) return Promise.resolve([]);
    return sb.from("published_briefs")
      .select("id,title,dek,category,author_name,published_at,cover_url,sponsored,sponsor_name")
      .order("published_at", { ascending: false })
      .limit(500)
      .then(function (r) { if (r.error) throw r.error; return Array.isArray(r.data) ? r.data : []; })
      .catch(function () { return []; });
  }
  function mergePublishedStories(rows) {
    var seen = {};
    items.forEach(function (x) { seen[(x.headline + "|" + x.category).toLowerCase()] = true; });
    (rows || []).forEach(function (s) {
      if (!s || !s.id || !s.title) return;
      var key = (String(s.title) + "|" + String(s.category || "News")).toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      items.push({
        headline: String(s.title),
        link: new URL("story.html?id=" + encodeURIComponent(s.id), location.href).href,
        outlet: String(s.author_name || "IronTeal"),
        category: String(s.category || "News"),
        date: String(s.published_at || "").slice(0, 10),
        time: String(s.published_at || ""),
        summary: String(s.dek || ""),
        via: "IronTeal",
        cms: true,
        id: String(s.id),
        cover_url: safeUrl(s.cover_url),
        sponsored: !!s.sponsored,
        sponsor_name: String(s.sponsor_name || ""),
        n: items.length
      });
    });
  }

  function dayLabel(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
    if (!m) return "";
    var dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var n = new Date(), t = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    if (dt.getTime() === t) return "Today";
    if (dt.getTime() === t - 86400000) return "Yesterday";
    return dt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }
  // Exact publish time when the feed gave one, so fresh cards read "20 min ago".
  function ago(x) {
    var t = Date.parse(x.time || "");
    if (isNaN(t)) return "";
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 2) return "Just now";
    if (m < 60) return m + " min ago";
    if (m < 1440) return Math.round(m / 60) + " h ago";
    return "";
  }
  function when(x) { return ago(x) || dayLabel(x.date); }

  // Share row: WhatsApp, X and copy link.
  function shareRow(x) {
    var row = el("div", "share");
    var text = x.headline + " " + x.link;
    var wa = el("a", "", "WhatsApp");
    wa.href = "https://wa.me/?text=" + encodeURIComponent(text);
    wa.target = "_blank"; wa.rel = "noopener";
    row.appendChild(wa);
    var tw = el("a", "", "X");
    tw.href = "https://x.com/intent/post?text=" + encodeURIComponent(x.headline) + "&url=" + encodeURIComponent(x.link);
    tw.target = "_blank"; tw.rel = "noopener";
    row.appendChild(tw);
    var cp = el("button", "", "Copy link");
    cp.type = "button";
    cp.addEventListener("click", function () {
      if (!(navigator.clipboard && navigator.clipboard.writeText)) return;
      navigator.clipboard.writeText(x.link).then(function () {
        cp.textContent = "Copied";
        setTimeout(function () { cp.textContent = "Copy link"; }, 1500);
      }, function () {});
    });
    row.appendChild(cp);
    return row;
  }

  function card(x, cls, withSummary, withShare) {
    var a = el("article", "item" + (cls ? " " + cls : ""));
    if (x.cms && x.cover_url) {
      var cover = el("img", "item-cover");
      var credit = coverCredits["story-" + x.id];
      cover.src = x.cover_url; cover.alt = (credit && credit.alt) || (x.headline + " — story cover"); cover.loading = "lazy";
      cover.onerror = function () { cover.onerror = null; cover.src = "og/newsroom-card.png"; };
      a.appendChild(cover);
      appendCoverCredit(a, x.id);
    }
    if (x.cms && x.sponsored) a.appendChild(el("p", "sponsor-label", "Sponsored" + (x.sponsor_name ? " · " + x.sponsor_name : "")));
    a.appendChild(el("p", "kicker", x.kicker || x.category));
    var h = el("h3");
    var l = el("a", "", x.headline);
    l.href = x.link; l.target = x.cms ? "_self" : "_blank"; l.rel = x.cms ? "" : "noopener";
    h.appendChild(l);
    a.appendChild(h);
    a.appendChild(el("p", "meta", [x.outlet, when(x)].filter(Boolean).join(" · ") + (x.via ? " · via " + x.via : "")));
    if (withSummary && x.summary) a.appendChild(el("p", "sum", x.summary));
    if (x.take) {
      var take = el("p", "take");
      take.appendChild(el("strong", "", "My take: "));
      take.appendChild(document.createTextNode(x.take));
      a.appendChild(take);
    }
    if (withShare) a.appendChild(shareRow(x));
    return a;
  }
  function fill(box, list, cls, withSummary, empty, withShare) {
    if (!box) return;
    box.textContent = "";
    if (!list.length) { box.appendChild(el("p", "empty", empty || "Nothing here yet.")); return; }
    list.forEach(function (x) { box.appendChild(card(x, cls, withSummary, withShare)); });
  }

  // The lead is the newest story; the next four are the newest from other topics, so the top is varied.
  function pickTop(list) {
    var top = [list[0]], used = {};
    used[list[0].link] = 1;
    CATS.forEach(function (c) {
      var x = list.filter(function (i) { return i.category === c && !used[i.link]; })[0];
      if (x && top.length < 5) { top.push(x); used[x.link] = 1; }
    });
    list.forEach(function (x) { if (top.length < 5 && !used[x.link]) { top.push(x); used[x.link] = 1; } });
    return top;
  }

  // Latest keeps the date order but caps each topic, so one busy feed can't take the whole block.
  function pickLatest(list, used) {
    var pool = list.filter(function (x) { return !used[x.link]; });
    var picks = [], count = {}, chosen = {};
    pool.forEach(function (x) {
      if (picks.length >= 12 || count[x.category] >= 3) return;
      picks.push(x); count[x.category] = (count[x.category] || 0) + 1; chosen[x.link] = 1;
    });
    pool.forEach(function (x) { if (picks.length < 12 && !chosen[x.link]) { picks.push(x); chosen[x.link] = 1; } });
    return picks;
  }

  // The masthead strip: the same "Latest" ticker readers see on the portfolio page.
  function ticker(list) {
    var box = $("hero-ticker"), track = $("tick-track");
    if (!box || !track) return;
    var seen = {}, picked = [];
    list.forEach(function (x) {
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
        var a = el("a", "tick-item", x.headline);
        a.href = x.link;
        a.title = x.headline + (x.outlet ? " — " + x.outlet : "");
        a.target = x.cms ? "_self" : "_blank";
        a.rel = x.cms ? "" : "noopener";
        if (x.outlet) a.appendChild(el("em", "", x.outlet));
        group.appendChild(a);
      });
      track.appendChild(group);
    }
    box.hidden = false;
  }

  function renderKenya(feedData) {
    var helper = window.IronTealKenyaNews;
    var selection = helper ? helper.select(items) : { latest: [], achievements: [] };
    var latest = selection.latest.map(function (x) {
      return Object.assign({}, x, { kicker: "Kenya · " + (x.outlet || "Verified publisher") });
    });
    var achievements = selection.achievements.map(function (x) {
      return Object.assign({}, x, { kicker: "Kenya progress · " + (x.outlet || "Verified publisher") });
    });
    fill($("kenya-achievement-headlines"), achievements, "", true,
      "No recent achievement headlines from the approved publisher list yet. The official benchmarks below remain available.", false);
    fill($("kenya-latest"), latest, "", true,
      "No current Kenya headlines from the approved publisher list are available. Check again after the next scheduled headline refresh.", false);
    var status = $("kenya-updated");
    if (status) {
      var updated = new Date(feedData && feedData.updated || "");
      var count = latest.length;
      status.textContent = (isNaN(updated.getTime())
        ? "Source-screened headlines"
        : "Headline feed refreshed " + updated.toLocaleString("en-GB", { timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short" }) + " (Nairobi time)") +
        " · " + count + " current Kenya stories from approved publisher domains.";
    }
  }

  function renderFront() {
    if (!items.length) {
      $("status").textContent = "No headlines yet. They appear after the daily update has run.";
      return;
    }
    var top = pickTop(items), used = {};
    top.forEach(function (x) { used[x.link] = 1; });
    fill($("lead"), [top[0]], "lead", true, "", true);
    fill($("top-side"), top.slice(1), "", false, "", true);
    var latest = pickLatest(items, used);
    var usedAll = {};
    top.forEach(function (x) { usedAll[x.link] = 1; });
    latest.forEach(function (x) { usedAll[x.link] = 1; });
    fill($("latest-list"), latest, "", true, "", true);
    CATS.forEach(function (c) {
      var pool = items.filter(function (x) { return x.category === c && !usedAll[x.link]; });
      if (!pool.length) pool = items.filter(function (x) { return x.category === c; });
      fill($("col-" + c.toLowerCase()), pool.slice(0, 5), "", false, "No " + c + " headlines yet.");
    });
    trending();
  }

  function trending() {
    var list = $("trending-list"), box = $("trending");
    if (!list || !box) return;
    var since = Date.now() - 3 * 86400000, count = {};
    items.forEach(function (x) {
      var t = Date.parse(x.time || x.date);
      if (!isNaN(t) && t < since) return;
      var seen = {};
      (x.headline.toLowerCase().match(/[a-z][a-z']{3,}/g) || []).forEach(function (w) {
        if (STOP.indexOf(w) < 0 && !seen[w]) { seen[w] = 1; count[w] = (count[w] || 0) + 1; }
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
        $("search-input").value = w;
        state.q = w;
        if (render()) $("results").scrollIntoView({ behavior: "smooth", block: "start" });
      });
      list.appendChild(b);
    });
    box.hidden = false;
  }

  // ----- explore filters -----
  function matches(x) {
    if (!state.q) return true;
    return [x.headline, x.summary, x.outlet, x.category].join(" ").toLowerCase().indexOf(state.q.toLowerCase()) > -1;
  }
  function inRange(x) {
    if (!state.when) return true;
    var t = Date.parse(x.time || x.date);
    if (isNaN(t)) return true;
    return t >= Date.now() - Number(state.when) * 86400000;
  }
  function baseFiltered() {
    return items.filter(function (x) {
      return matches(x) && inRange(x) && (!state.outlet || x.outlet === state.outlet);
    });
  }
  function visibleRows() {
    var rows = baseFiltered();
    if (state.cat !== "All") rows = rows.filter(function (x) { return x.category === state.cat; });
    rows = rows.slice();
    if (state.sort === "oldest") rows.reverse();
    else if (state.sort === "az") rows.sort(function (a, b) { return a.headline.localeCompare(b.headline); });
    return rows;
  }
  function hasFilters() {
    return Boolean(state.q) || state.cat !== "All" || Boolean(state.outlet) || Boolean(state.when) || state.sort !== "newest";
  }

  function buildChips() {
    var box = $("chips");
    if (!box) return;
    ["All"].concat(CATS).forEach(function (c) {
      var b = el("button", "chip");
      b.type = "button";
      b.setAttribute("aria-pressed", c === state.cat ? "true" : "false");
      b.appendChild(document.createTextNode(c));
      b.appendChild(el("span", "chipn", "0"));
      b.addEventListener("click", function () {
        state.cat = c;
        render();
        if (hasFilters()) $("results").scrollIntoView({ behavior: "smooth", block: "start" });
      });
      chipEls[c] = b;
      box.appendChild(b);
    });
  }

  function paintChips() {
    if (!Object.keys(chipEls).length) buildChips();
    var base = baseFiltered();
    ["All"].concat(CATS).forEach(function (c) {
      var b = chipEls[c];
      if (!b) return;
      var n = c === "All" ? base.length : base.filter(function (x) { return x.category === c; }).length;
      b.setAttribute("aria-pressed", c === state.cat ? "true" : "false");
      var span = b.querySelector(".chipn");
      if (span) span.textContent = String(n);
    });
  }

  function paintMeta(total) {
    var meta = $("results-meta");
    if (!meta) return;
    meta.textContent = "";
    var strong = el("strong", "", total + (total === 1 ? " result" : " results"));
    meta.appendChild(strong);
    var bits = [];
    if (state.cat !== "All") bits.push(state.cat);
    if (state.outlet) bits.push(state.outlet);
    if (state.when) bits.push("past " + state.when + (state.when === "1" ? " day" : " days"));
    if (state.q) bits.push("matching “" + state.q + "”");
    if (state.sort === "oldest") bits.push("oldest first");
    if (state.sort === "az") bits.push("A–Z");
    if (bits.length) meta.appendChild(document.createTextNode(" · " + bits.join(" · ")));
    if (hasFilters()) {
      var c = el("button", "clearall", "Clear all");
      c.type = "button";
      c.addEventListener("click", resetFilters);
      meta.appendChild(c);
    }
  }

  function resetFilters() {
    state.q = "";
    state.cat = "All";
    state.outlet = "";
    state.when = "";
    state.sort = "newest";
    $("search-input").value = "";
    $("filter-outlet").value = "";
    $("filter-when").value = "";
    $("filter-sort").value = "newest";
    render();
  }

  function render() {
    paintChips();
    var active = hasFilters();
    $("front").hidden = active;
    $("results").hidden = !active;
    $("search-clear").hidden = !state.q;
    if (active) {
      var rows = visibleRows();
      fill($("results-list"), rows.slice(0, 60), "", true, "No headlines match those filters.", true);
      $("results-title").textContent = state.q ? "Search results" : "Browse headlines";
      paintMeta(rows.length);
    }
    saveUrl();
    return active;
  }

  function saveUrl() {
    try {
      var p = new URLSearchParams();
      if (state.q) p.set("q", state.q);
      if (state.cat !== "All") p.set("cat", state.cat);
      if (state.outlet) p.set("outlet", state.outlet);
      if (state.when) p.set("when", state.when);
      if (state.sort !== "newest") p.set("sort", state.sort);
      var qs = p.toString();
      history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
    } catch (e) {}
  }

  function restoreState() {
    var p;
    try { p = new URLSearchParams(location.search); } catch (e) { return; }
    var q = (p.get("q") || "").trim();
    if (q) state.q = q;
    var c = p.get("cat");
    if (c && CATS.indexOf(c) > -1) state.cat = c;
    var o = p.get("outlet");
    if (o) state.outlet = o;
    var w = p.get("when");
    if (w === "1" || w === "3" || w === "7") state.when = w;
    var s = p.get("sort");
    if (s === "oldest" || s === "az") state.sort = s;
    $("search-input").value = state.q;
    $("search-clear").hidden = !state.q;
  }

  function populateOutlets() {
    var sel = $("filter-outlet");
    var seen = {};
    items.forEach(function (x) { if (x.outlet) seen[x.outlet] = 1; });
    Object.keys(seen).sort(function (a, b) { return a.localeCompare(b); }).forEach(function (o) {
      var opt = document.createElement("option");
      opt.value = o;
      opt.textContent = o;
      sel.appendChild(opt);
    });
    if (state.outlet && !seen[state.outlet]) state.outlet = "";
    sel.value = state.outlet;
    $("filter-when").value = state.when;
    $("filter-sort").value = state.sort;
  }

  // ----- Editor's picks and Today's briefing (Google Sheet rows) -----
  // Sheet columns: headline | link | outlet | date | summary | category | take | pick | briefing
  // pick=yes shows the row under Editor's picks; briefing=yes on up to 8 rows with a
  // date like 2026-12-09 builds Today's briefing. Uses SHEET_URL from settings.js.
  function parseCSV(text) {
    text = String(text || "").replace(/^\uFEFF/, "");
    var rows = [], row = [], field = "", quoted = false, i, ch;
    for (i = 0; i < text.length; i++) {
      ch = text.charAt(i);
      if (quoted) {
        if (ch === '"') { if (text.charAt(i + 1) === '"') { field += '"'; i++; } else { quoted = false; } }
        else { field += ch; }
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
  function flag(v) { return /^(yes|y|true|1)$/i.test(String(v || "")); }
  function loadSheet() {
    if (typeof SHEET_URL === "undefined" || !SHEET_URL) return Promise.resolve([]);
    return fetch(SHEET_URL + (SHEET_URL.indexOf("?") > -1 ? "&" : "?") + "cb=" + Date.now())
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
      .then(function (t) {
        var rows = parseCSV(t);
        if (!rows.length) return [];
        var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
        return rows.slice(1).map(function (r) {
          var o = {};
          head.forEach(function (h, i) { o[h] = (r[i] || "").trim(); });
          return o;
        });
      }).catch(function () { return []; });
  }
  function renderSheet(rows) {
    if (!rows || !rows.length) return;
    var picks = rows.filter(function (r) { return flag(r.pick) && r.headline && safeUrl(r.link); })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; }).slice(0, 5)
      .map(function (r) {
        return { headline: r.headline, link: safeUrl(r.link), outlet: r.outlet || "", category: r.category || "News",
                 kicker: "Editor's pick", date: r.date || "", summary: r.summary || "", take: r.take || "" };
      });
    if (picks.length) {
      fill($("picks-list"), picks, "", true, "", true);
      $("picks").hidden = false;
    }

    var lines = rows.filter(function (r) { return flag(r.briefing) && r.headline && /^\d{4}-\d{2}-\d{2}$/.test(r.date || ""); });
    if (!lines.length) return;
    var day = lines.map(function (r) { return r.date; }).sort().pop();
    var ol = $("briefing-list");
    ol.textContent = "";
    lines.filter(function (r) { return r.date === day; }).slice(0, 8).forEach(function (r) {
      var li = el("li");
      var link = safeUrl(r.link);
      if (link) {
        var a = el("a", "", r.headline);
        a.href = link; a.target = "_blank"; a.rel = "noopener";
        li.appendChild(a);
      } else {
        li.appendChild(document.createTextNode(r.headline));
      }
      var note = r.take || r.summary;
      if (note) li.appendChild(el("small", "", note));
      ol.appendChild(li);
    });
    var label = dayLabel(day);
    $("briefing-title").textContent = label === "Today" ? "Today's briefing" : "Briefing — " + (label || day);
    $("briefing").hidden = false;
  }

  // ----- start -----
  $("today").textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  restoreState();
  loadSheet().then(renderSheet);

  var timer;
  $("search-input").addEventListener("input", function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      state.q = $("search-input").value.trim();
      render();
    }, 180);
  });
  $("search-form").addEventListener("submit", function (e) {
    e.preventDefault();
    clearTimeout(timer);
    state.q = $("search-input").value.trim();
    if (render()) $("results").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("search-clear").addEventListener("click", function () {
    $("search-input").value = "";
    state.q = "";
    render();
  });
  $("filter-outlet").addEventListener("change", function () { state.outlet = this.value; render(); });
  $("filter-when").addEventListener("change", function () { state.when = this.value; render(); });
  $("filter-sort").addEventListener("change", function () {
    state.sort = this.value;
    if (render()) $("results").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
      e.preventDefault();
      $("search-input").focus();
    }
  });

  var url = typeof NEWS_URL !== "undefined" ? NEWS_URL : "news.json";
  getJSON(url).catch(function () { return getJSON("news.json"); }).catch(function () { return { items: [], updated: null }; }).then(function (d) {
    items = (d && Array.isArray(d.items) ? d.items : []).map(function (x, i) {
      return { headline: String((x && x.headline) || ""), link: safeUrl(x && x.link), outlet: String((x && x.outlet) || ""),
               category: String((x && x.category) || "News"), date: String((x && x.date) || ""), time: String((x && x.time) || ""),
               summary: String((x && x.summary) || ""), via: String((x && x.via) || ""), n: i };
    }).filter(function (x) { return x.headline && x.link; })
      .sort(function (a, b) {
        var ka = a.time || (a.date ? a.date + "T00:00:00.000Z" : "");
        var kb = b.time || (b.date ? b.date + "T00:00:00.000Z" : "");
        return ka < kb ? 1 : ka > kb ? -1 : a.n - b.n;
      });
    return Promise.all([loadPublishedStories(), loadCoverCredits()]).then(function (results) {
      mergePublishedStories(results[0]);
      items.sort(function (a, b) {
        var ka = a.time || (a.date ? a.date + "T00:00:00.000Z" : "");
        var kb = b.time || (b.date ? b.date + "T00:00:00.000Z" : "");
        return ka < kb ? 1 : ka > kb ? -1 : a.n - b.n;
      });
      ticker(items);
    var when = new Date(d && d.updated);
    if (!isNaN(when.getTime())) {
      $("updated").textContent = "Updated " + when.toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) + " (UTC).";
    }
    populateOutlets();
    renderKenya(d);
    renderFront();
    render();
    });
  }).catch(function () {
    $("status").textContent = "Couldn't load the headlines. Please try again in a few minutes.";
  });
})();
