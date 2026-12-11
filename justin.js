// Live "News just in" strip. Shows the newest IronTeal stories together with
// the day's top headlines from around the world. Refreshes from the published
// stories every 45 seconds; the world feed is re-read every five minutes.
(function () {
  var POLL_MS = 45000;
  var FEED_MS = 5 * 60000;
  var ROTATE_MS = 7000;
  var NEW_MS = 60 * 60000;

  var main = document.querySelector("main");
  if (!main || !main.parentNode) return;

  var box = document.createElement("div");
  box.className = "justin";
  box.id = "justin";
  box.hidden = true;
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "News just in");

  var tag = document.createElement("span");
  tag.className = "justin-tag";
  var dot = document.createElement("span");
  dot.className = "justin-dot";
  tag.appendChild(dot);
  tag.appendChild(document.createTextNode("News just in"));
  box.appendChild(tag);

  var thumbEl = document.createElement("img");
  thumbEl.className = "justin-thumb";
  thumbEl.alt = "";
  thumbEl.width = 64;
  thumbEl.height = 64;
  box.appendChild(thumbEl);

  var line = document.createElement("span");
  line.className = "justin-line";
  box.appendChild(line);

  var timeEl = document.createElement("span");
  timeEl.className = "justin-time";
  box.appendChild(timeEl);

  main.parentNode.insertBefore(box, main);

  var BEATS = [
    [["health", "clinic", "hospital", "tobacco", "mental"], "health"],
    [["security", "policing", "police", "crime", "terror"], "security"],
    [["tourism", "travel", "hotel", "business", "conference"], "tourism"],
    [["football", "sport"], "football"],
    [["technology", "tech", "digital", "startup", "code"], "tech"],
    [["music", "song", "concert"], "music"],
    [["art", "culture", "theatre", "film"], "arts"],
    [["county", "government", "governor", "public"], "county"]
  ];

  function thumb(category, text) {
    var t = (" " + (category || "") + " " + (text || "") + " ").toLowerCase();
    for (var i = 0; i < BEATS.length; i++) {
      for (var j = 0; j < BEATS[i][0].length; j++) {
        if (t.indexOf(BEATS[i][0][j]) >= 0) return "img/thumbs/" + BEATS[i][1] + ".jpg";
      }
    }
    return "img/thumbs/news.jpg";
  }

  var briefs = [];
  var feed = [];
  var items = [];
  var idx = 0;
  var known = null;
  var rotating = false;

  function ago(iso) {
    var t = Date.parse(iso);
    if (!t) return "";
    var d = Math.max(0, Date.now() - t);
    var m = Math.round(d / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    var h = Math.round(m / 60);
    if (h < 24) return h === 1 ? "1 hour ago" : h + " hours ago";
    var days = Math.round(h / 24);
    return days === 1 ? "yesterday" : days + " days ago";
  }

  function briefItem(r) {
    if (!r || !r.id || !r.title || !r.published_at) return null;
    return {
      key: "b:" + r.id,
      href: "story.html?id=" + encodeURIComponent(r.id),
      title: r.title,
      outlet: "IronTeal",
      time: r.published_at,
      thumb: /^https?:\/\//i.test(r.cover_url || "") ? r.cover_url : thumb(r.category, r.title)
    };
  }

  function feedItem(x) {
    var link = String(x.link || "").trim();
    var title = String(x.headline || "").trim();
    if (!link || !title) return null;
    var date = String(x.date || "").trim();
    return {
      key: "n:" + link,
      href: link,
      title: title,
      outlet: String(x.outlet || "").trim(),
      time: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date + "T06:00:00Z" : "",
      thumb: thumb(x.category, title)
    };
  }

  function merge() {
    var seen = {}, list = [];
    function add(x) {
      if (!x || !x.title || !x.href || seen[x.key]) return;
      seen[x.key] = 1;
      list.push(x);
    }
    for (var i = 0; i < briefs.length; i++) add(briefs[i]);
    for (var j = 0; j < feed.length; j++) add(feed[j]);
    list.sort(function (a, b) {
      var ta = Date.parse(a.time) || 0, tb = Date.parse(b.time) || 0;
      return tb - ta;
    });
    return list.slice(0, 8);
  }

  function show(i) {
    if (!items.length) return;
    idx = ((i % items.length) + items.length) % items.length;
    var it = items[idx];
    line.textContent = "";
    var a = document.createElement("a");
    a.href = it.href;
    a.textContent = it.title;
    if (/^https?:/i.test(it.href)) { a.target = "_blank"; a.rel = "noopener"; }
    line.appendChild(a);
    if (it.outlet) {
      var src = document.createElement("span");
      src.className = "justin-src";
      src.textContent = " · " + it.outlet;
      line.appendChild(src);
    }
    if (it.key.indexOf("b:") === 0 && it.time && Date.now() - Date.parse(it.time) < NEW_MS) {
      var badge = document.createElement("span");
      badge.className = "justin-new";
      badge.textContent = "New";
      line.appendChild(badge);
    }
    thumbEl.src = it.thumb;
    timeEl.textContent = it.time ? ago(it.time) : "";
  }

  function render() {
    var list = merge();
    if (!list.length) { box.hidden = true; return; }

    var currentKey = items.length ? items[idx].key : null;
    var fresh = false;
    if (known) {
      for (var j = 0; j < list.length; j++) {
        if (!known[list[j].key]) fresh = true;
        known[list[j].key] = 1;
      }
    } else {
      known = {};
      for (var m = 0; m < list.length; m++) known[list[m].key] = 1;
    }

    items = list;
    box.hidden = false;

    var keep = -1;
    for (var k = 0; k < list.length; k++) if (list[k].key === currentKey) keep = k;
    idx = fresh ? 0 : keep > -1 ? keep : 0;
    show(idx);

    if (fresh) {
      box.classList.remove("justin-fresh");
      void box.offsetWidth;
      box.classList.add("justin-fresh");
    }
    if (!rotating && items.length > 1) {
      rotating = true;
      setInterval(function () { show(idx + 1); }, ROTATE_MS);
    }
  }

  function loadBriefs(sb) {
    sb.from("published_briefs")
      .select("id,title,category,cover_url,published_at")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(12)
      .then(function (r) {
        if (!r || r.error || !r.data) return;
        var out = [];
        for (var i = 0; i < r.data.length; i++) {
          var it = briefItem(r.data[i]);
          if (it) out.push(it);
        }
        briefs = out;
        render();
      }, function () {});
  }

  function loadFeed() {
    var url = typeof NEWS_URL === "string" ? NEWS_URL : "";
    if (!url || typeof fetch !== "function") return;
    fetch(url + (url.indexOf("?") > -1 ? "&" : "?") + "t=" + Date.now())
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var rows = d && Array.isArray(d.items) ? d.items : [];
        var out = [];
        for (var i = 0; i < rows.length; i++) {
          var it = feedItem(rows[i]);
          if (it) out.push(it);
        }
        feed = out;
        render();
      }).catch(function () {});
  }

  function connect(tries) {
    var sb = typeof RMS !== "undefined" ? RMS.init() : null;
    if (!sb) {
      if (tries > 0) setTimeout(function () { connect(tries - 1); }, 200);
      return;
    }
    loadBriefs(sb);
    setInterval(function () {
      if (!document.hidden) loadBriefs(sb);
    }, POLL_MS);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) { loadBriefs(sb); loadFeed(); }
    });
  }

  loadFeed();
  setInterval(function () {
    if (!document.hidden) loadFeed();
  }, FEED_MS);
  connect(50);
})();
