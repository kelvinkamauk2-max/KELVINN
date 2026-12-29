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
const ids=["sudoku-board","sudoku-level","sudoku-status","sudoku-time","sudoku-completed","sudoku-new","sudoku-check","sudoku-hint","sudoku-reset","tab-sudoku","tab-crossword","tab-wordsearch","tab-memory","sudoku-panel","crossword-panel","wordsearch-panel","memory-panel","crossword-grid","crossword-status","crossword-check","crossword-hint","crossword-clear","wordsearch-grid","wordsearch-words","wordsearch-status","wordsearch-check","wordsearch-reset","wordsearch-clear-selection","wordsearch-time","memory-grid","memory-moves","memory-pairs","memory-status","memory-new","game-completions"];
const elements={};
ids.forEach(id=>{elements[id]=new MockElement(id.endsWith("-panel")?"section":"div",id);});
elements["sudoku-level"].value="easy";
elements["tab-sudoku"].setAttribute("aria-pressed","true");
const document={readyState:"complete",getElementById(id){return elements[id]||null;},createElement(tag){return new MockElement(tag);},addEventListener(){}};
const storage={};
const localStorage={getItem(k){return Object.prototype.hasOwnProperty.call(storage,k)?storage[k]:null;},setItem(k,v){storage[k]=String(v);}};
const context={document,localStorage,Date,Math,JSON,console,setInterval(){return 1;},clearInterval(){},setTimeout(fn){return 1;},clearTimeout(){},window:{console}};
vm.runInNewContext(fs.readFileSync("mind-games.js","utf8"),context,{filename:"mind-games.js"});
const solution="534678912672195348198342567859761423426853791713924856961537284287419635345286179";
assert.equal(elements["sudoku-board"].children.length,81,"Sudoku renders 81 cells");
let blankCount=elements["sudoku-board"].children.filter(cell=>!cell.readOnly).length;
assert.ok(blankCount>0,"Sudoku contains playable cells");
for(let i=0;i<blankCount;i++)elements["sudoku-hint"].click();
elements["sudoku-check"].click();
assert.match(elements["sudoku-status"].textContent,/Excellent/,"Sudoku check completes a correct solution");
assert.equal(String(elements["sudoku-completed"].textContent),"1","Sudoku completion count increments once");
elements["sudoku-reset"].click();
assert.ok(elements["sudoku-board"].children.every((cell,i)=>cell.readOnly||cell.value===""),"Sudoku reset clears all editable cells");
elements["sudoku-hint"].click();
assert.ok(elements["sudoku-board"].children.some(cell=>!cell.readOnly&&cell.value!==""),"Sudoku hint fills an editable cell");
elements["tab-crossword"].click();
assert.equal(elements["crossword-panel"].hidden,false,"Crossword tab opens its panel");
assert.equal(elements["crossword-grid"].children.length,16,"Crossword renders 16 cells");
"BALLAREALEADLADY".split("").forEach((letter,i)=>{elements["crossword-grid"].children[i].value=letter;});
elements["crossword-check"].click();
assert.match(elements["crossword-status"].textContent,/Brilliant/,"Crossword validates across and down words");
elements["crossword-clear"].click();
assert.ok(elements["crossword-grid"].children.every(cell=>cell.value===""),"Crossword clear empties every cell");
elements["crossword-hint"].click();
assert.ok(elements["crossword-grid"].children.some(cell=>cell.value!==""),"Crossword hint reveals a letter");
elements["tab-wordsearch"].click();
assert.equal(elements["wordsearch-grid"].children.length,64,"Word Search renders 64 selectable cells");
assert.equal(elements["wordsearch-words"].children.length,5,"Word Search lists all five target words");
[0,7,16,25].forEach(i=>elements["wordsearch-grid"].children[i].click());
elements["wordsearch-check"].click();
assert.match(elements["wordsearch-status"].textContent,/straight line/i,"Word Search rejects non-contiguous selections");
elements["wordsearch-clear-selection"].click();
function findWordPath(target){
 const dirs=[[0,1],[1,0],[0,-1],[-1,0],[1,1],[1,-1],[-1,1],[-1,-1]],cells=elements["wordsearch-grid"].children;
 for(let r=0;r<8;r++)for(let c=0;c<8;c++)for(const [dr,dc] of dirs){
  const er=r+dr*(target.length-1),ec=c+dc*(target.length-1);if(er<0||er>=8||ec<0||ec>=8)continue;
  const path=[];for(let k=0;k<target.length;k++)path.push((r+dr*k)*8+(c+dc*k));
  if(path.map(i=>cells[i].textContent).join("")===target)return path;
 }
 return null;
}
for(const target of ["NEWS","READ","STORY","TEAL","ORBIT"]){
 const path=findWordPath(target);assert.ok(path,"Generated puzzle contains "+target);
 path.forEach(i=>elements["wordsearch-grid"].children[i].click());
 elements["wordsearch-check"].click();
}
assert.match(elements["wordsearch-status"].textContent,/all five words/i,"Word Search accepts all five target words");
assert.equal(elements["wordsearch-words"].children.filter(x=>x.classList.contains("found")).length,5,"All found words are marked");
elements["wordsearch-reset"].click();
assert.equal(elements["wordsearch-grid"].children.length,64,"New Word Search puzzle is rendered on reset");
assert.equal(elements["wordsearch-words"].children.filter(x=>x.classList.contains("found")).length,0,"Reset clears every found-word marker");
assert.equal(elements["wordsearch-time"].textContent,"00:00","Reset restarts the Word Search timer");
assert.match(elements["wordsearch-status"].textContent,/New puzzle ready/i,"Reset confirms a new puzzle is ready");
elements["wordsearch-grid"].children[0].click();
elements["wordsearch-clear-selection"].click();
assert.equal(elements["wordsearch-grid"].children[0].getAttribute("aria-pressed"),"false","Clear selection removes selected cells without resetting puzzle");
elements["tab-memory"].click();
assert.equal(elements["memory-grid"].children.length,8,"Memory Match renders eight cards");
elements["memory-grid"].children[0].click();
elements["memory-grid"].children[1].click();
assert.equal(elements["memory-moves"].textContent,"1","Memory Match counts a two-card move");
assert.ok(elements["memory-status"].textContent.length>0,"Memory Match provides feedback after a move");
elements["memory-new"].click();
assert.equal(elements["memory-moves"].textContent,"0","New Memory Match round resets moves");
assert.equal(elements["memory-pairs"].textContent,"0","New Memory Match round resets pairs");
assert.match(elements["game-completions"].textContent,/Sudoku.*Crossword.*Word Search.*Memory Match/,"Completion summary covers all games");
console.log("Mind Games interaction tests passed: Sudoku, Crossword, Word Search, Memory Match and tab navigation.");
