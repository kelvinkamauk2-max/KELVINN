const fs = require("fs");
const assert = require("assert");
const html = fs.readFileSync("mind-games.html", "utf8");
const nav = fs.readFileSync("mind-games-navigation.js", "utf8");
const game = fs.readFileSync("mind-games.js", "utf8");

for (const id of ["tab-sudoku", "tab-crossword", "tab-wordsearch", "tab-memory"]) {
  assert(html.includes('id="' + id + '"'), "Missing game tab: " + id);
  assert(nav.includes('"' + id + '"'), "Deep-link route missing for " + id);
}
assert(html.includes('src="mind-games-navigation.js" defer'), "Deep-link controller must load after the game controller");
assert(nav.includes("hashchange"), "Changing a game fragment must switch the active game");
assert(nav.includes("tab.click()"), "A direct game URL must activate its matching tab");
assert(game.includes('id') && game.includes("newWordPuzzle"), "Word Search reset handler must remain present");
assert(game.includes("clearInterval(wordTimer)") && game.includes("wordSelection=[]"), "Word Search reset must clear its timer and selection");
console.log("Mind Games navigation and reset regression checks passed.");
