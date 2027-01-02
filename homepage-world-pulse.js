(function () {
  "use strict";
  var status = document.getElementById("home-world-pulse-status");
  var host = document.getElementById("home-world-pulse-stories");
  if (!status || !host) return;
  var places = [
    { label: "Nairobi, Kenya", precision: "City-level", aliases: ["Nairobi"] },
    { label: "Mombasa, Kenya", precision: "City-level", aliases: ["Mombasa"] },
    { label: "Lagos, Nigeria", precision: "City-level", aliases: ["Lagos"] },
    { label: "New York, United States", precision: "City-level", aliases: ["New York City", "New York"] },
    { label: "London, United Kingdom", precision: "City-level", aliases: ["London"] },
    { label: "Seoul, South Korea", precision: "City-level", aliases: ["Seoul"] },
    { label: "Tokyo, Japan", precision: "City-level", aliases: ["Tokyo"] },
    { label: "Gaza City, Palestine", precision: "City-level", aliases: ["Gaza City", "Gaza"] },
    { label: "Kyiv, Ukraine", precision: "City-level", aliases: ["Kyiv", "Kiev"] },
    { label: "South Korea", precision: "Country-level", aliases: ["South Korea"] },
    { label: "Kenya", precision: "Country-level", aliases: ["Kenya"] },
    { label: "United States", precision: "Country-level", aliases: ["United States", "U.S.", "USA"] },
    { label: "United Kingdom", precision: "Country-level", aliases: ["United Kingdom", "Britain", "UK"] },
    { label: "Japan", precision: "Country-level", aliases: ["Japan"] }
  ];
  function locationFor(story) {
    var text = String(story.headline || "") + " " + String(story.summary || "");
    for (var i = 0; i < places.length; i += 1) {
      for (var j = 0; j < places[i].aliases.length; j += 1) {
        var alias = places[i].aliases[j];
        if (new RegExp("(^|[^a-z0-9])" + alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=$|[^a-z0-9])", "i").test(text)) return places[i];
      }
    }
    return null;
  }
  function make(tag, className, value) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (value) node.textContent = value;
    return node;
  }
  function render(items) {
    var seen = {};
    var selected = [];
    items.forEach(function (item) {
      var url = String(item.link || "").trim();
      var headline = String(item.headline || "").trim();
      if (!headline || !/^https?:\/\//i.test(url)) return;
      var place = locationFor(item);
      if (!place || seen[place.label]) return;
      seen[place.label] = true;
      selected.push({ item: item, place: place });
    });
    selected.slice(0, 3).forEach(function (entry) {
      var card = make("article", "home-world-pulse-card");
      var meta = make("p", "home-world-pulse-meta", entry.place.label + " · Approximate " + entry.place.precision.toLowerCase() + " match");
      var heading = make("h3", "", entry.item.headline);
      var source = make("p", "home-world-pulse-source", String(entry.item.outlet || "Source not named") + (entry.item.date ? " · " + entry.item.date : ""));
      var link = make("a", "home-world-pulse-source-link", "Open original report ↗");
      link.href = entry.item.link;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      card.appendChild(meta);
      card.appendChild(heading);
      card.appendChild(source);
      card.appendChild(link);
      host.appendChild(card);
    });
    if (selected.length) {
      status.textContent = "Live newsroom feed · " + selected.length + " location-linked stories shown";
    } else {
      status.textContent = "No recent headlines could be confidently matched to a location. Explore the full Living Globe for the complete feed.";
    }
  }
  fetch("news.json?cb=" + Date.now(), { cache: "no-store" })
    .then(function (response) {
      if (!response.ok) throw new Error("Newsroom feed returned HTTP " + response.status);
      return response.json();
    })
    .then(function (payload) {
      var items = payload && Array.isArray(payload.items) ? payload.items : [];
      render(items);
    })
    .catch(function () {
      status.textContent = "The live location feed is temporarily unavailable. The full Living Globe remains available.";
    });
})();