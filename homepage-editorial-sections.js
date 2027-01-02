(function () {
  "use strict";
  var root = document.querySelector(".home-page");
  if (!root) return;
  var latest = document.getElementById("home-latest-feed");
  var live = document.getElementById("home-live-content");
  var topics = document.getElementById("home-topic-grid");
  var analysis = document.getElementById("home-analysis-grid");
  var coverCredits = {};
  var esc = function (value) {
    return String(value || "").replace(/[&<>"']/g, function (c) {
      return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
    });
  };
  function storyId(item) {
    var link = item.querySelector("link");
    var value = link ? link.textContent.trim() : "";
    var match = value.match(/\/stories\/([a-f0-9-]+)\.html/i);
    return match ? match[1] : "";
  }
  function storyHref(item) {
    var link = item.querySelector("link");
    var value = link ? link.textContent.trim() : "";
    var id = storyId(item);
    return id ? "story.html?id=" + encodeURIComponent(id) : (value.indexOf("https://") === 0 ? value : "newsroom.html");
  }
  function parseItem(item) {
    var title = item.querySelector("title");
    var desc = item.querySelector("description");
    var date = item.querySelector("pubDate");
    var category = item.querySelector("category");
    var image = item.getElementsByTagName("enclosure")[0];
    return {
      title: title ? title.textContent.trim() : "Untitled story",
      description: desc ? desc.textContent.trim() : "",
      date: date ? date.textContent.trim() : "",
      category: category ? category.textContent.trim() : "News",
      image: (coverCredits["story-" + storyId(item)] && (coverCredits["story-" + storyId(item)].file || coverCredits["story-" + storyId(item)].url)) || (image ? image.getAttribute("url") : ""),
      href: storyHref(item)
    };
  }
  function makeEmpty(message) {
    var p = document.createElement("p");
    p.className = "home-editorial-empty";
    p.textContent = message;
    return p;
  }
  function makeLink(item, compact) {
    var a = document.createElement("a");
    a.className = compact ? "home-latest-item" : "home-analysis-card";
    a.href = item.href;
    var title = document.createElement("strong");
    title.textContent = item.title;
    if (compact) {
      var img = document.createElement("img");
      img.loading = "lazy";
      img.alt = "";
      img.src = item.image || "og/newsroom-card.png";
      img.onerror = function () { img.remove(); };
      var copy = document.createElement("span");
      var small = document.createElement("small");
      small.textContent = item.category + (item.date ? " · " + new Date(item.date).toLocaleDateString() : "");
      copy.append(title, small);
      a.append(img, copy);
    } else {
      var desc = document.createElement("small");
      desc.textContent = item.description.slice(0, 180) || item.category;
      var type = document.createElement("span");
      type.textContent = "Read analysis ↗";
      a.append(title, desc, type);
    }
    return a;
  }
  function addTopic(name, items) {
    var card = document.createElement("article");
    card.className = "home-topic-card";
    var h = document.createElement("h3");
    h.textContent = name;
    card.appendChild(h);
    items.slice(0, 3).forEach(function (item) {
      var a = document.createElement("a");
      a.href = item.href;
      a.textContent = item.title;
      card.appendChild(a);
    });
    return card;
  }
  fetch("covers.json?homepage-sections=" + Date.now(), {cache:"no-store"})
    .then(function (response) { return response.ok ? response.json() : {}; })
    .catch(function () { return {}; })
    .then(function (credits) { coverCredits = credits && typeof credits === "object" ? credits : {}; return fetch("feed.xml?homepage-sections=" + Date.now(), {cache:"no-store"}); })
    .then(function (response) { if (!response.ok) throw new Error("Feed unavailable"); return response.text(); })
    .then(function (xmlText) {
      var xml = new DOMParser().parseFromString(xmlText, "application/xml");
      if (xml.querySelector("parsererror")) throw new Error("Invalid feed");
      var items = Array.prototype.slice.call(xml.querySelectorAll("channel > item")).map(parseItem);
      if (!items.length) throw new Error("No published stories");
      if (latest) {
        latest.replaceChildren();
        items.slice(0, 8).forEach(function (item) { latest.appendChild(makeLink(item, true)); });
        if (!latest.children.length) latest.appendChild(makeEmpty("No recent stories are available yet."));
      }
      var liveItems = items.filter(function (item) {
        return /live|developing|updates|rolling coverage/i.test(item.category + " " + item.title);
      });
      if (live) {
        live.replaceChildren();
        if (liveItems.length) {
          var list = document.createElement("div");
          list.className = "home-topic-card";
          var liveHeading = document.createElement("h3"); liveHeading.textContent = "ACTIVE COVERAGE"; list.appendChild(liveHeading);
          liveItems.slice(0, 3).forEach(function (item) {
            var a = document.createElement("a"); a.href = item.href; a.textContent = item.title; list.appendChild(a);
          });
          live.appendChild(list);
        } else {
          live.appendChild(makeEmpty("No live or developing coverage is currently marked by the newsroom. Check the latest published updates."));
        }
      }
      var groups = [
        {name:"World", test:/world|international|global|africa/i},
        {name:"Kenya", test:/kenya|nairobi|county|politic|governance/i},
        {name:"Business & Markets", test:/business|market|econom|finance|trade|bank/i},
        {name:"Technology", test:/technology|tech|digital|science|artificial intelligence|ai/i},
        {name:"Sport", test:/sport|football|athletic|rugby/i},
        {name:"Culture & Lifestyle", test:/culture|music|fashion|lifestyle|arts|entertainment/i}
      ];
      if (topics) {
        topics.replaceChildren();
        groups.forEach(function (group) {
          var matches = items.filter(function (item) { return group.test.test(item.category + " " + item.title); });
          if (matches.length) topics.appendChild(addTopic(group.name, matches));
        });
        if (!topics.children.length) topics.appendChild(makeEmpty("Topic desks are ready. New published stories will appear here as they are added to the newsroom feed."));
      }
      if (analysis) {
        analysis.replaceChildren();
        var opinions = items.filter(function (item) { return /analysis|opinion|commentary|editorial|perspective|review/i.test(item.category); });
        opinions.slice(0, 3).forEach(function (item) { analysis.appendChild(makeLink(item, false)); });
        if (!analysis.children.length) analysis.appendChild(makeEmpty("No analysis or opinion pieces are currently labelled in the published feed. This section will show them when the desk publishes them."));
      }
    })
    .catch(function () {
      [latest, live, topics, analysis].forEach(function (target) {
        if (target && !target.children.length) target.appendChild(makeEmpty("This section is temporarily unavailable. Please visit the full newsroom."));
      });
    });
})();