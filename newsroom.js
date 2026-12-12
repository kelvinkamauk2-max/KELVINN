// Newsroom page: a front page built from the daily headlines. It only reads news.json and stores nothing.
(function () {
  var CATS = ["World", "Business", "Technology", "Football", "Health", "Music", "Arts"];
  var STOP = ("the and with from that this have after over into their about says will what they more been were your than when just also " +
    "could would there which while before between against under onto still first other some most only back year years new news said make made take takes today week").split(" ");
  var items = [];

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
  function dayLabel(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
    if (!m) return "";
    var dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var n = new Date(), t = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    if (dt.getTime() === t) return "Today";
    if (dt.getTime() === t - 86400000) return "Yesterday";
    return dt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }

  function card(x, cls, withSummary) {
    var a = el("article", "item" + (cls ? " " + cls : ""));
    a.appendChild(el("p", "kicker", x.category));
    var h = el("h3");
    var l = el("a", "", x.headline);
    l.href = x.link; l.target = "_blank"; l.rel = "noopener";
    h.appendChild(l);
    a.appendChild(h);
    a.appendChild(el("p", "meta", [x.outlet, dayLabel(x.date)].filter(Boolean).join(" · ") + (x.via ? " · via " + x.via : "")));
    if (withSummary && x.summary) a.appendChild(el("p", "sum", x.summary));
    return a;
  }
  function fill(box, list, cls, withSummary, empty) {
    if (!box) return;
    box.textContent = "";
    if (!list.length) { box.appendChild(el("p", "empty", empty || "Nothing here yet.")); return; }
    list.forEach(function (x) { box.appendChild(card(x, cls, withSummary)); });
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
        a.target = "_blank";
        a.rel = "noopener";
        if (x.outlet) a.appendChild(el("em", "", x.outlet));
        group.appendChild(a);
      });
      track.appendChild(group);
    }
    box.hidden = false;
  }

  function render() {
    if (!items.length) {
      $("status").textContent = "No headlines yet. They appear after the daily update has run.";
      return;
    }
    var top = pickTop(items), used = {};
    top.forEach(function (x) { used[x.link] = 1; });
    fill($("lead"), [top[0]], "lead", true);
    fill($("top-side"), top.slice(1), "", false);
    var latest = pickLatest(items, used);
    var usedAll = {};
    top.forEach(function (x) { usedAll[x.link] = 1; });
    latest.forEach(function (x) { usedAll[x.link] = 1; });
    fill($("latest-list"), latest, "", true);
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
      var t = Date.parse(x.date);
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
      b.addEventListener("click", function () { $("search-input").value = w; search(w); });
      list.appendChild(b);
    });
    box.hidden = false;
  }

  function search(q) {
    q = String(q || "").trim().toLowerCase();
    $("search-clear").hidden = !q;
    if (q.length < 2) {
      $("front").hidden = false; $("results").hidden = true; $("search-status").textContent = "";
      return;
    }
    var hits = items.filter(function (x) {
      return [x.headline, x.summary, x.outlet, x.category].join(" ").toLowerCase().indexOf(q) > -1;
    }).slice(0, 60);
    $("front").hidden = true; $("results").hidden = false;
    $("search-status").textContent = hits.length + " result" + (hits.length === 1 ? "" : "s") + " for “" + q + "”";
    fill($("results-list"), hits, "", true, "No headlines match “" + q + "”.");
  }

  // ----- start -----
  $("today").textContent = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("search-form").addEventListener("submit", function (e) { e.preventDefault(); search($("search-input").value); });
  $("search-clear").addEventListener("click", function () { $("search-input").value = ""; search(""); });

  var url = typeof NEWS_URL !== "undefined" ? NEWS_URL : "news.json";
  getJSON(url).catch(function () { return getJSON("news.json"); }).then(function (d) {
    items = (d && Array.isArray(d.items) ? d.items : []).map(function (x, i) {
      return { headline: String((x && x.headline) || ""), link: safeUrl(x && x.link), outlet: String((x && x.outlet) || ""),
               category: String((x && x.category) || "News"), date: String((x && x.date) || ""), summary: String((x && x.summary) || ""),
               via: String((x && x.via) || ""), n: i };
    }).filter(function (x) { return x.headline && x.link; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : a.n - b.n; });
    ticker(items);
    var when = new Date(d && d.updated);
    if (!isNaN(when.getTime())) {
      $("updated").textContent = "Updated " + when.toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) + " (UTC).";
    }
    render();
  }).catch(function () {
    $("status").textContent = "Couldn't load the headlines. Please try again in a few minutes.";
  });
})();
