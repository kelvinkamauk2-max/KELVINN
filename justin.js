// Live "News just in" ticker. Newest IronTeal stories and the day's top
// headlines from around the world scroll past with their topic labels.
// Refreshes from the published stories every 45 seconds; the world feed is
// re-read every five minutes.
(function () {
  var POLL_MS = 45000;
  var FEED_MS = 5 * 60000;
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

  var bird = document.createElement("span");
  bird.className = "justin-bird";
  bird.setAttribute("aria-hidden", "true");
  bird.innerHTML =
    '<svg viewBox="0 0 56 36" focusable="false">' +
      '<path class="b-tail" d="M25 15 L1 4 L8 14 Z"/>' +
      '<path class="b-tail" d="M25 18 L1 32 L8 21 Z"/>' +
      '<ellipse class="b-body" cx="31" cy="16.5" rx="8.5" ry="5"/>' +
      '<circle class="b-body" cx="38.5" cy="13" r="4.4"/>' +
      '<path class="b-beak" d="M42.6 12.2 L50 13.6 L42.6 15 Z"/>' +
      '<circle class="b-eye" cx="39.6" cy="11.8" r=".9"/>' +
      '<path class="b-farwing" d="M28 16 C29 23 39 23 37.5 16 Z"/>' +
      '<path class="b-wing" d="M29 12 C28 1.5 42 1 39.5 12 Z"/>' +
    "</svg>";
  box.appendChild(bird);

  var view = document.createElement("div");
  view.className = "justin-view";
  var track = document.createElement("div");
  track.className = "justin-track";
  view.appendChild(track);
  box.appendChild(view);

  main.parentNode.insertBefore(box, main);

  var briefs = [];
  var feed = [];
  var items = [];
  var lastSig = "";
  var known = null;

  function ago(iso) {
    var t = Date.parse(iso);
    if (!t) return "";
    var m = Math.round(Math.max(0, Date.now() - t) / 60000);
    if (m < 1) return "now";
    if (m < 60) return m + "m ago";
    var h = Math.round(m / 60);
    if (h < 24) return h + "h ago";
    return Math.round(h / 24) + "d ago";
  }

  function briefItem(r) {
    if (!r || !r.id || !r.title || !r.published_at) return null;
    return {
      key: "b:" + r.id,
      href: "story.html?id=" + encodeURIComponent(r.id),
      title: r.title,
      topics: String(r.category || "").trim() || "Newsroom",
      outlet: "IronTeal",
      time: r.published_at
    };
  }

  function feedItem(x) {
    var link = String(x.link || "").trim();
    var title = String(x.headline || "").trim();
    if (!link || !title) return null;
    var date = String(x.date || "").trim();
    var time = String(x.time || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}T/.test(time)) time = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date + "T06:00:00Z" : "";
    return {
      key: "n:" + link,
      href: link,
      title: title,
      topics: String(x.category || "").trim() || "World",
      outlet: String(x.outlet || "").trim(),
      time: time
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

  function makeItem(it) {
    // The whole entry is one link, so clicking the topic, headline or time all work.
    var a = document.createElement("a");
    a.className = "justin-item";
    a.href = it.href;
    a.title = it.title + (it.outlet ? " — " + it.outlet : "");
    if (/^https?:/i.test(it.href)) { a.target = "_blank"; a.rel = "noopener"; }

    var topic = document.createElement("span");
    topic.className = "justin-topic";
    topic.textContent = it.topics;
    a.appendChild(topic);

    var title = document.createElement("span");
    title.className = "justin-title";
    title.textContent = it.title;
    a.appendChild(title);

    if (it.outlet) {
      var src = document.createElement("span");
      src.className = "justin-src";
      src.textContent = " · " + it.outlet;
      a.appendChild(src);
    }

    if (it.time) {
      var t = document.createElement("span");
      t.className = "justin-time";
      t.textContent = ago(it.time);
      a.appendChild(t);
    }

    if (it.key.indexOf("b:") === 0 && it.time && Date.now() - Date.parse(it.time) < NEW_MS) {
      var badge = document.createElement("span");
      badge.className = "justin-new";
      badge.textContent = "New";
      a.appendChild(badge);
    }
    return a;
  }

  // Two identical sequences make the rightward scroll loop without a jump.
  function fill(list) {
    track.textContent = "";
    for (var pass = 0; pass < 2; pass++) {
      var seq = document.createElement("span");
      seq.className = "justin-seq";
      for (var i = 0; i < list.length; i++) seq.appendChild(makeItem(list[i]));
      if (pass === 1) {
        seq.setAttribute("aria-hidden", "true");
        Array.prototype.forEach.call(seq.querySelectorAll("a"), function (a) {
          a.tabIndex = -1;
        });
      }
      track.appendChild(seq);
    }
    track.style.animationDuration = Math.max(60, list.length * 9) + "s";
  }

  function render() {
    var list = merge();
    if (!list.length) { box.hidden = true; return; }

    var fresh = false;
    var sigParts = [];
    for (var i = 0; i < list.length; i++) sigParts.push(list[i].key);
    var sig = sigParts.join("|");
    if (known) {
      for (var j = 0; j < list.length; j++) if (!known[list[j].key]) fresh = true;
    }
    known = {};
    for (var k = 0; k < list.length; k++) known[list[k].key] = 1;

    items = list;
    box.hidden = false;

    if (sig !== lastSig) {
      lastSig = sig;
      fill(items);
    }

    if (fresh) {
      box.classList.remove("justin-fresh");
      void box.offsetWidth;
      box.classList.add("justin-fresh");
    }
  }

  function loadBriefs(sb) {
    sb.from("published_briefs")
      .select("id,title,category,published_at")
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
