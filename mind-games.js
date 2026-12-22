(function(){
"use strict";
var solution="534678912672195348198342567859761423426853791713924856961537284287419635345286179";
var levels={easy:30,medium:42,hard:52},boardEl=document.getElementById("sudoku-board"),levelEl=document.getElementById("sudoku-level"),statusEl=document.getElementById("sudoku-status"),timeEl=document.getElementById("sudoku-time"),completedEl=document.getElementById("sudoku-completed");
var puzzle="",cells=[],started=Date.now(),timer=null,finished=false;
function stats(){try{return JSON.parse(localStorage.getItem("it-mind-games")||"{}");}catch(e){return {};}}
function saveStats(s){try{localStorage.setItem("it-mind-games",JSON.stringify(s));}catch(e){}}
function paintCompleted(){var s=stats();completedEl.textContent=Number(s.sudokuCompleted)||0;}
function clock(){if(finished)return;var n=Math.floor((Date.now()-started)/1000);timeEl.textContent=String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
function newPuzzle(){
 var count=levels[levelEl.value],order=[],seen={};
 for(var i=0;order.length<81;i++){var k=(i*37)%81;if(!seen[k]){seen[k]=1;order.push(k);}}
 var blanks={};for(var j=0;j<count;j++)blanks[order[j]]=1;
 puzzle=solution.split("").map(function(v,i){return blanks[i]?"0":v;}).join("");
 renderSudoku();started=Date.now();finished=false;timeEl.textContent="00:00";statusEl.textContent="Fill each row, column and 3×3 box with numbers 1–9.";if(timer)clearInterval(timer);timer=setInterval(clock,1000);
}
function renderSudoku(){
 boardEl.replaceChildren();cells=[];
 for(var i=0;i<81;i++){var input=document.createElement("input");input.className="sudoku-cell";input.type="text";input.inputMode="numeric";input.maxLength=1;input.autocomplete="off";input.dataset.index=i;input.setAttribute("aria-label","Row "+(Math.floor(i/9)+1)+", column "+(i%9+1));if(puzzle[i]!=="0"){input.value=puzzle[i];input.readOnly=true;input.classList.add("given");}else{input.addEventListener("input",function(){this.value=this.value.replace(/[^1-9]/g,"").slice(0,1);this.classList.remove("invalid");statusEl.textContent="";});}boardEl.appendChild(input);cells.push(input);}
}
function checkSudoku(){
 var wrong=0,empty=0;
 cells.forEach(function(c,i){c.classList.remove("invalid");if(puzzle[i]==="0"){if(!c.value){empty++;}else if(c.value!==solution[i]){wrong++;c.classList.add("invalid");}}});
 if(wrong){statusEl.textContent=wrong+" incorrect square(s). Red entries need another look.";return;}
 if(empty){statusEl.textContent="So far, so good. "+empty+" empty square(s) remain.";return;}
 finished=true;clearInterval(timer);var s=stats();s.sudokuCompleted=(Number(s.sudokuCompleted)||0)+1;saveStats(s);paintCompleted();statusEl.textContent="Excellent! Sudoku completed in "+timeEl.textContent+". Start a new puzzle when you're ready.";
}
function hintSudoku(){var choices=[];cells.forEach(function(c,i){if(puzzle[i]==="0"&&c.value!==solution[i])choices.push(i);});if(!choices.length){statusEl.textContent="No hints needed — check your completed grid.";return;}var i=choices[Math.floor(Math.random()*choices.length)];cells[i].value=solution[i];cells[i].classList.remove("invalid");statusEl.textContent="Hint placed at row "+(Math.floor(i/9)+1)+", column "+(i%9+1)+".";}
function resetSudoku(){cells.forEach(function(c,i){if(puzzle[i]==="0"){c.value="";c.classList.remove("invalid");}});statusEl.textContent="Puzzle reset. Your timer continues.";}
document.getElementById("sudoku-new").addEventListener("click",newPuzzle);levelEl.addEventListener("change",newPuzzle);document.getElementById("sudoku-check").addEventListener("click",checkSudoku);document.getElementById("sudoku-hint").addEventListener("click",hintSudoku);document.getElementById("sudoku-reset").addEventListener("click",resetSudoku);paintCompleted();paintGameCounts();newPuzzle();
var tabS=document.getElementById("tab-sudoku"),tabC=document.getElementById("tab-crossword"),panelS=document.getElementById("sudoku-panel"),panelC=document.getElementById("crossword-panel");
function show(which){var sudoku=which==="sudoku";tabS.setAttribute("aria-pressed",String(sudoku));tabC.setAttribute("aria-pressed",String(!sudoku));panelS.hidden=!sudoku;panelC.hidden=sudoku;}
tabS.addEventListener("click",function(){show("sudoku");});tabC.addEventListener("click",function(){show("crossword");});
var answers=["BALL","AREA","LEAD","LADY"],crosswordSolved=false,grid=document.getElementById("crossword-grid"),crossStatus=document.getElementById("crossword-status"),crossCells=[];
function paintGameCounts(){var s=stats();var el=document.getElementById("game-completions");if(el)el.textContent="Completed on this device: "+(Number(s.sudokuCompleted)||0)+" Sudoku · "+(Number(s.crosswordCompleted)||0)+" Crossword";}\nfunction renderCrossword(){grid.replaceChildren();crossCells=[];for(var i=0;i<16;i++){var c=document.createElement("input");c.type="text";c.maxLength=1;c.autocomplete="off";c.inputMode="text";c.className="crossword-cell";c.setAttribute("aria-label","Row "+(Math.floor(i/4)+1)+", column "+(i%4+1));c.addEventListener("input",function(){this.value=this.value.replace(/[^a-z]/ig,"").toUpperCase().slice(0,1);});grid.appendChild(c);crossCells.push(c);}}
function readRows(){var rows=[];for(var r=0;r<4;r++)rows.push(crossCells.slice(r*4,r*4+4).map(function(c){return c.value.toUpperCase();}).join(""));return rows;}
function checkCrossword(){var rows=readRows(),cols=[];for(var c=0;c<4;c++)cols.push([0,1,2,3].map(function(r){return crossCells[r*4+c].value.toUpperCase();}).join(""));var right=0;rows.concat(cols).forEach(function(w,i){if(w===answers[i%4])right++;});crossCells.forEach(function(c){c.style.background="var(--bg)";});if(right===8){crossStatus.textContent="Brilliant! All eight across and down entries are correct.";if(!crosswordSolved){var s=stats();s.crosswordCompleted=(Number(s.crosswordCompleted)||0)+1;saveStats(s);crosswordSolved=true;paintGameCounts();}}else{crossStatus.textContent=right+" of 8 words are correct. Check the crossing letters and clues.";for(var r=0;r<4;r++){for(var c=0;c<4;c++){var idx=r*4+c;if(rows[r]!==answers[r]&&cols[c]!==answers[c])crossCells[idx].style.background="#fee2e2";}}}}
function hintCrossword(){for(var i=0;i<16;i++){if(crossCells[i].value.toUpperCase()!==answers[Math.floor(i/4)][i%4]){crossCells[i].value=answers[Math.floor(i/4)][i%4];crossStatus.textContent="One letter revealed. Keep solving!";return;}}crossStatus.textContent="The grid is filled. Check your answers.";}
document.getElementById("crossword-check").addEventListener("click",checkCrossword);document.getElementById("crossword-hint").addEventListener("click",hintCrossword);document.getElementById("crossword-clear").addEventListener("click",function(){crossCells.forEach(function(c){c.value="";c.style.background="var(--bg)";});crosswordSolved=false;crossStatus.textContent="Grid cleared. Start again!";});renderCrossword();
})();