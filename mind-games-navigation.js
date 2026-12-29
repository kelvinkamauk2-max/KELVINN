(function () {
  "use strict";

  var routes = {
    "tab-sudoku": "sudoku",
    "tab-crossword": "crossword",
    "tab-wordsearch": "wordsearch",
    "tab-memory": "memory"
  };

  function activateFromHash() {
    var key = (window.location.hash || "").slice(1);
    var game = routes[key];
    if (!game) return;
    var tab = document.getElementById("tab-" + game);
    var panel = document.getElementById(game + "-panel");
    if (!tab || !panel) return;
    if (tab.getAttribute("aria-pressed") !== "true") tab.click();
    panel.hidden = false;
    Array.prototype.forEach.call(document.querySelectorAll(".game-panel"), function (item) {
      if (item !== panel) item.hidden = true;
    });
  }

  function bindTabHashes() {
    Object.keys(routes).forEach(function (id) {
      var tab = document.getElementById(id);
      if (!tab) return;
      tab.addEventListener("click", function () {
        var nextHash = "#" + id;
        if (window.location.hash !== nextHash && window.history && window.history.replaceState) {
          window.history.replaceState(null, "", nextHash);
        }
      });
    });
    activateFromHash();
    window.addEventListener("hashchange", activateFromHash);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindTabHashes);
  } else {
    bindTabHashes();
  }
})();
