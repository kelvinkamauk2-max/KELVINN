"use strict";
const fs=require("node:fs");
const vm=require("node:vm");
const assert=require("node:assert/strict");
class MockElement{
 constructor(tag,id){this.tagName=tag.toUpperCase();this.id=id||"";this.children=[];this.listeners={};this.attributes={};this.dataset={};this.style={};this.className="";this.classList={add:(v)=>{this._classes=this._classes||new Set();this._classes.add(v);},remove:(v)=>{this._classes=this._classes||new Set();this._classes.delete(v);},contains:(v)=>!!this._classes&&this._classes.has(v)};this.value="";this.textContent="";this.hidden=false;this.disabled=false;this.readOnly=false;}
 appendChild(n){this.children.push(n);return n;}
 replaceChildren(){this.children=[];}
 addEventListener(name,fn){(this.listeners[name]||(this.listeners[name]=[])).push(fn);}
 setAttribute(k,v){this.attributes[k]=String(v);}
 getAttribute(k){return this.attributes[k]||null;}
 click(){(this.listeners.click||[]).forEach(fn=>fn.call(this,{target:this,preventDefault(){}}));}
}
const ids=["sudoku-board","sudoku-level","sudoku-status","sudoku-time","sudoku-completed","sudoku-new","sudoku-check","sudoku-hint","sudoku-reset","tab-sudoku","tab-crossword","tab-wordsearch","tab-memory","sudoku-panel","crossword-panel","wordsearch-panel","memory-panel","crossword-grid","crossword-status","crossword-check","crossword-hint","crossword-clear","wordsearch-grid","wordsearch-words","wordsearch-status","wordsearch-check","wordsearch-reset","memory-grid","memory-moves","memory-pairs","memory-status","memory-new","game-completions"];
const elements={};
ids.forEach(id=>{elements[id]=new MockElement(id.endsWith("-panel")?"section":"div",id);});
elements["sudoku-level"].value="easy";
elements["tab-sudoku"].setAttribute("aria-pressed","true");
const document={readyState:"complete",getElementById(id){return elements[id]||null;},createElement(tag){return new MockElement(tag);},addEventListener(){}};
const storage={};
const localStorage={getItem(k){return Object.prototype.hasOwnProperty.call(storage,k)?storage[k]:null;},setItem(k,v){storage[k]=String(v);}};
const context={document,localStorage,Date,Math,JSON,console,setInterval(){return 1;},clearInterval(){},setTimeout(fn){fn();return 1;},window:{console}};
vm.runInNewContext(fs.readFileSync("mind-games.js","utf8"),context,{filename:"mind-games.js"});
const solution="534678912672195348198342567859761423426853791713924856961537284287419635345286179";
assert.equal(elements["sudoku-board"].children.length,81,"Sudoku renders 81 cells");
let blankCount=0;
elements["sudoku-board"].children.forEach((cell,i)=>{if(!cell.readOnly){cell.value=solution[i];blankCount++;}});
assert.ok(blankCount>0,"Sudoku contains playable cells");
elements["sudoku-check"].click();
assert.match(elements["sudoku-status"].textContent,/Excellent/,"Sudoku check completes a correct solution");
elements["tab-crossword"].click();
assert.equal(elements["crossword-panel"].hidden,false,"Crossword tab opens its panel");
assert.equal(elements["crossword-grid"].children.length,16,"Crossword renders 16 cells");
"BALLAREALEADLADY".split("").forEach((letter,i)=>{elements["crossword-grid"].children[i].value=letter;});
elements["crossword-check"].click();
assert.match(elements["crossword-status"].textContent,/Brilliant/,"Crossword validates across and down words");
elements["tab-wordsearch"].click();
assert.equal(elements["wordsearch-grid"].children.length,64,"Word Search renders 64 selectable cells");
[[0,1,2,3],[10,11,12,13],[16,17,18,19,20],[27,28,29,30],[32,33,34,35,36]].forEach(indices=>{
 indices.forEach(i=>elements["wordsearch-grid"].children[i].click());
 elements["wordsearch-check"].click();
});
assert.match(elements["wordsearch-status"].textContent,/all five words/i,"Word Search accepts all five target words");
elements["tab-memory"].click();
assert.equal(elements["memory-grid"].children.length,8,"Memory Match renders eight cards");
elements["memory-grid"].children[0].click();
elements["memory-grid"].children[1].click();
assert.equal(elements["memory-moves"].textContent,"1","Memory Match counts a two-card move");
assert.ok(elements["memory-status"].textContent.length>0,"Memory Match provides feedback after a move");
assert.match(elements["game-completions"].textContent,/Sudoku.*Crossword.*Word Search.*Memory Match/,"Completion summary covers all games");
console.log("Mind Games interaction tests passed: Sudoku, Crossword, Word Search, Memory Match and tab navigation.");
