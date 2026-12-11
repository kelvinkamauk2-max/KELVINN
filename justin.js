// Live "News just in" strip. Refreshes from the published stories every
// 45 seconds and picks up a just-published headline without a reload.
(function () {
  var POLL_MS = 45000;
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

  var line = document.createElement("span");
  line.className = "justin-line";
  box.appendChild(line);

  var timeEl = document.createElement("span");
  timeEl.className = "justin-time";
  box.appendChild(timeEl);

  main.parentNode.insertBefore(box, main);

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

  function show(i) {
    if (!items.length) return;
    idx = ((i % items.length) + items.length) % items.length;
    var it = items[idx];
    line.textContent = "";
    var a = document.createElement("a");
    a.href = "story.html?id=" + encodeURIComponent(it.id);
    a.textContent = it.title;
    line.appendChild(a);
    if (Date.now() - Date.parse(it.published_at) < NEW_MS) {
      var badge = document.createElement("span");
      badge.className = "justin-new";
      badge.textContent = "New";
      line.appendChild(badge);
    }
    timeEl.textContent = ago(it.published_at);
  }

  function setItems(rows) {
    var seen = {};
    var list = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || !r.id || !r.title || !r.published_at || seen[r.id]) continue;
      seen[r.id] = 1;
      list.push(r);
    }
    if (!list.length) { box.hidden = true; return; }

    var currentId = items.length ? items[idx].id : null;
    var fresh = false;
    if (known) {
      for (var j = 0; j < list.length; j++) {
        if (!known[list[j].id]) fresh = true;
        known[list[j].id] = 1;
      }
    } else {
      known = seen;
    }

    items = list;
    box.hidden = false;

    var keep = -1;
    for (var k = 0; k < list.length; k++) if (list[k].id === currentId) keep = k;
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

  function load(sb) {
    sb.from("published_briefs")
      .select("id,title,published_at")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(8)
      .then(function (r) {
        if (!r || r.error || !r.data) return;
        setItems(r.data);
      }, function () {});
  }

  function connect(tries) {
    var sb = typeof RMS !== "undefined" ? RMS.init() : null;
    if (!sb) {
      if (tries > 0) setTimeout(function () { connect(tries - 1); }, 200);
      return;
    }
    load(sb);
    setInterval(function () {
      if (!document.hidden) load(sb);
    }, POLL_MS);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) load(sb);
    });
  }

  connect(50);
})();
