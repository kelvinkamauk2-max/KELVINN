(function(){
"use strict";
function boot(){
 var required=["sudoku-board","sudoku-level","sudoku-status","crossword-grid","crossword-status","wordsearch-grid","wordsearch-status","memory-grid","memory-status","game-completions"];
 for(var r=0;r<required.length;r++){if(!document.getElementById(required[r]))throw new Error("Missing game element: "+required[r]);}
 var solution="",baseDigits=[1,2,3,4,5,6,7,8,9];
 var levels={easy:30,medium:42,hard:52},boardEl=document.getElementById("sudoku-board"),levelEl=document.getElementById("sudoku-level"),sudokuStatus=document.getElementById("sudoku-status"),timeEl=document.getElementById("sudoku-time"),completedEl=document.getElementById("sudoku-completed");
 var puzzle="",cells=[],started=Date.now(),timer=null,finished=false;
 function stats(){try{return JSON.parse(localStorage.getItem("it-mind-games")||"{}");}catch(e){return {};}}
 function saveStats(s){try{localStorage.setItem("it-mind-games",JSON.stringify(s));}catch(e){}}
 function paintCounts(){var s=stats();if(completedEl)completedEl.textContent=Number(s.sudokuCompleted)||0;var out=document.getElementById("game-completions");out.textContent="Completed on this device: "+(Number(s.sudokuCompleted)||0)+" Sudoku · "+(Number(s.crosswordCompleted)||0)+" Crossword · "+(Number(s.wordSearchCompleted)||0)+" Word Search · "+(Number(s.memoryCompleted)||0)+" Memory Match";}
 function clock(){if(finished)return;var n=Math.floor((Date.now()-started)/1000);timeEl.textContent=String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
 function shuffle(list){for(var i=list.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1)),tmp=list[i];list[i]=list[j];list[j]=tmp;}return list;}
 function generateSolution(){var bands=shuffle([0,1,2]),rows=[],stacks=shuffle([0,1,2]),cols=[];bands.forEach(function(b){shuffle([0,1,2]).forEach(function(r){rows.push(b*3+r);});});stacks.forEach(function(s){shuffle([0,1,2]).forEach(function(col){cols.push(s*3+col);});});var digits=shuffle(baseDigits.slice()),matrix=rows.map(function(r){return cols.map(function(col){return digits[(r*3+Math.floor(r/3)+col)%9];});});if(Math.random()<.5)matrix=matrix[0].map(function(_,i){return matrix.map(function(row){return row[i];});});return matrix.map(function(row){return row.join("");}).join("");}
 function newPuzzle(){solution=generateSolution();var count=levels[levelEl.value]||30,positions=shuffle(Array.from({length:81},function(_,i){return i;})),blanks={};for(var j=0;j<count;j++)blanks[positions[j]]=1;puzzle=solution.split("").map(function(v,i){return blanks[i]?"0":v;}).join("");renderSudoku();started=Date.now();finished=false;timeEl.textContent="00:00";sudokuStatus.textContent="A fresh puzzle is ready. Fill each row, column and 3×3 box with numbers 1–9.";if(timer)clearInterval(timer);timer=setInterval(clock,1000);}
 function renderSudoku(){boardEl.replaceChildren();cells=[];for(var i=0;i<81;i++){var input=document.createElement("input");input.className="sudoku-cell";input.type="text";input.inputMode="numeric";input.maxLength=1;input.autocomplete="off";input.dataset.index=i;input.setAttribute("aria-label","Row "+(Math.floor(i/9)+1)+", column "+(i%9+1));if(puzzle[i]!=="0"){input.value=puzzle[i];input.readOnly=true;input.classList.add("given");}else{input.addEventListener("input",function(){this.value=this.value.replace(/[^1-9]/g,"").slice(0,1);this.classList.remove("invalid");sudokuStatus.textContent="";});}boardEl.appendChild(input);cells.push(input);}}
 function checkSudoku(){var wrong=0,empty=0;cells.forEach(function(c,i){c.classList.remove("invalid");if(puzzle[i]==="0"){if(!c.value)empty++;else if(c.value!==solution[i]){wrong++;c.classList.add("invalid");}}});if(wrong){sudokuStatus.textContent=wrong+" incorrect square(s). Red entries need another look.";return;}if(empty){sudokuStatus.textContent="So far, so good. "+empty+" empty square(s) remain.";return;}if(finished)return;finished=true;clearInterval(timer);var s=stats();s.sudokuCompleted=(Number(s.sudokuCompleted)||0)+1;saveStats(s);paintCounts();sudokuStatus.textContent="Excellent! Sudoku completed in "+timeEl.textContent+". Start a new puzzle when you're ready.";}
 function hintSudoku(){var choices=[];cells.forEach(function(c,i){if(puzzle[i]==="0"&&c.value!==solution[i])choices.push(i);});if(!choices.length){sudokuStatus.textContent="No hints needed — check your completed grid.";return;}var i=choices[Math.floor(Math.random()*choices.length)];cells[i].value=solution[i];cells[i].classList.remove("invalid");sudokuStatus.textContent="Hint placed at row "+(Math.floor(i/9)+1)+", column "+(i%9+1)+".";}
 function resetSudoku(){cells.forEach(function(c,i){if(puzzle[i]==="0"){c.value="";c.classList.remove("invalid");}});finished=false;started=Date.now();timeEl.textContent="00:00";if(timer)clearInterval(timer);timer=setInterval(clock,1000);sudokuStatus.textContent="Puzzle reset. Your timer has restarted.";}
 document.getElementById("sudoku-new").addEventListener("click",newPuzzle);levelEl.addEventListener("change",newPuzzle);document.getElementById("sudoku-check").addEventListener("click",checkSudoku);document.getElementById("sudoku-hint").addEventListener("click",hintSudoku);document.getElementById("sudoku-reset").addEventListener("click",resetSudoku);
 var gameNames=["sudoku","crossword","wordsearch","memory"];
 function show(which){gameNames.forEach(function(n){var tab=document.getElementById("tab-"+n),panel=document.getElementById(n+"-panel");tab.setAttribute("aria-pressed",String(n===which));panel.hidden=n!==which;});}
 gameNames.forEach(function(n){document.getElementById("tab-"+n).addEventListener("click",function(){show(n);});});
 var answers=["BALL","AREA","LEAD","LADY"],crossSolved=false,grid=document.getElementById("crossword-grid"),crossStatus=document.getElementById("crossword-status"),crossCells=[];
 function renderCrossword(){grid.replaceChildren();crossCells=[];for(var i=0;i<16;i++){var c=document.createElement("input");c.type="text";c.maxLength=1;c.autocomplete="off";c.inputMode="text";c.className="crossword-cell";c.setAttribute("aria-label","Row "+(Math.floor(i/4)+1)+", column "+(i%4+1));c.addEventListener("input",function(){this.value=this.value.replace(/[^a-z]/ig,"").toUpperCase().slice(0,1);this.style.background="var(--bg)";});grid.appendChild(c);crossCells.push(c);}}
 function checkCrossword(){var rows=[],cols=[];for(var r=0;r<4;r++)rows.push(crossCells.slice(r*4,r*4+4).map(function(c){return c.value.toUpperCase();}).join(""));for(var c=0;c<4;c++)cols.push([0,1,2,3].map(function(r){return crossCells[r*4+c].value.toUpperCase();}).join(""));var right=0;rows.concat(cols).forEach(function(w,i){if(w===answers[i%4])right++;});crossCells.forEach(function(c){c.style.background="var(--bg)";});if(right===8){crossStatus.textContent="Brilliant! All eight across and down entries are correct.";if(!crossSolved){var s=stats();s.crosswordCompleted=(Number(s.crosswordCompleted)||0)+1;saveStats(s);crossSolved=true;paintCounts();}}else{crossStatus.textContent=right+" of 8 words are correct. Check the crossing letters and clues.";for(var rr=0;rr<4;rr++){for(var cc=0;cc<4;cc++){var idx=rr*4+cc;if(rows[rr]!==answers[rr]&&cols[cc]!==answers[cc])crossCells[idx].style.background="#fee2e2";}}}}
 function hintCrossword(){for(var i=0;i<16;i++){var correct=answers[Math.floor(i/4)][i%4];if(crossCells[i].value.toUpperCase()!==correct){crossCells[i].value=correct;crossCells[i].style.background="var(--bg)";crossStatus.textContent="One letter revealed. Keep solving!";return;}}crossStatus.textContent="The grid is filled. Check your answers.";}
 document.getElementById("crossword-check").addEventListener("click",checkCrossword);document.getElementById("crossword-hint").addEventListener("click",hintCrossword);document.getElementById("crossword-clear").addEventListener("click",function(){crossCells.forEach(function(c){c.value="";c.style.background="var(--bg)";});crossSolved=false;crossStatus.textContent="Grid cleared. Start again!";});renderCrossword();
 var wordTargets=["NEWS","READ","STORY","TEAL","ORBIT"],wordRows=[],wordFound=[],wordSelection=[],wordGrid=document.getElementById("wordsearch-grid"),wordList=document.getElementById("wordsearch-words"),wordStatus=document.getElementById("wordsearch-status"),wordTime=document.getElementById("wordsearch-time"),wordStarted=Date.now(),wordTimer=null,wordFinished=false;
 function make(tag,value){var n=document.createElement(tag);n.textContent=value;return n;}
 function createWordPuzzle(){
  var size=8,dirs=[[0,1],[1,0],[0,-1],[-1,0],[1,1],[1,-1],[-1,1],[-1,-1]],grid,placed,attempts=0;
  do{
   grid=Array.from({length:size},function(){return Array(size).fill("");});placed=true;
   for(var wi=0;wi<wordTargets.length;wi++){
    var word=wordTargets[wi],ok=false;
    for(var tries=0;tries<250&&!ok;tries++){
     var d=dirs[Math.floor(Math.random()*dirs.length)],r=Math.floor(Math.random()*size),c=Math.floor(Math.random()*size),er=r+d[0]*(word.length-1),ec=c+d[1]*(word.length-1);
     if(er<0||er>=size||ec<0||ec>=size)continue;
     var fits=true;for(var k=0;k<word.length;k++){var existing=grid[r+d[0]*k][c+d[1]*k];if(existing&&existing!==word[k]){fits=false;break;}}
     if(!fits)continue;
     for(var j=0;j<word.length;j++)grid[r+d[0]*j][c+d[1]*j]=word[j];ok=true;
    }
    if(!ok){placed=false;break;}
   }
   attempts++;
  }while(!placed&&attempts<30);
  if(!placed)throw new Error("Could not generate a Word Search puzzle. Please try again.");
  for(var rr=0;rr<size;rr++)for(var cc=0;cc<size;cc++)if(!grid[rr][cc])grid[rr][cc]=String.fromCharCode(65+Math.floor(Math.random()*26));
  wordRows=grid.map(function(row){return row.join("");});
 }
 function wordClock(){if(wordFinished||!wordTime)return;var seconds=Math.floor((Date.now()-wordStarted)/1000);wordTime.textContent=String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");}
 function newWordPuzzle(){
  if(wordTimer)clearInterval(wordTimer);createWordPuzzle();wordFound=[];wordSelection=[];wordFinished=false;wordStarted=Date.now();if(wordTime)wordTime.textContent="00:00";wordTimer=setInterval(wordClock,1000);renderWordSearch();wordStatus.textContent="New puzzle ready. Find all five hidden words.";
 }
 function renderWordSearch(){
  wordGrid.replaceChildren();wordList.replaceChildren();
  wordTargets.forEach(function(w){var tag=make("span",w);if(wordFound.indexOf(w)>=0)tag.classList.add("found");wordList.appendChild(tag);});
  wordRows.forEach(function(row,r){row.split("").forEach(function(ch,c){var b=make("button",ch);b.type="button";b.className="word-cell";b.dataset.row=String(r);b.dataset.col=String(c);b.setAttribute("aria-label","Row "+(r+1)+", column "+(c+1)+", "+ch);b.setAttribute("aria-pressed",String(wordSelection.indexOf(r*8+c)>=0));b.addEventListener("click",function(){if(wordFinished)return;var idx=r*8+c,pos=wordSelection.indexOf(idx);if(pos>=0)wordSelection.splice(pos,1);else wordSelection.push(idx);renderWordSearch();});wordGrid.appendChild(b);});});
 }
 function isStraightSelection(indices){if(indices.length<2)return false;var firstRow=Math.floor(indices[0]/8),firstCol=indices[0]%8,dr=Math.floor(indices[1]/8)-firstRow,dc=indices[1]%8-firstCol;if(Math.abs(dr)>1||Math.abs(dc)>1||(!dr&&!dc))return false;for(var i=1;i<indices.length;i++){if(Math.floor(indices[i]/8)!==firstRow+dr*i||indices[i]%8!==firstCol+dc*i)return false;}return true;}
 function checkWordSearch(){
  if(wordFinished){wordStatus.textContent="Puzzle complete. Start a new puzzle to play again.";return;}
  if(!isStraightSelection(wordSelection)){wordStatus.textContent="Choose adjacent letters in one straight line. Diagonal, vertical and reverse words are allowed.";return;}
  var letters=wordSelection.map(function(i){return wordRows[Math.floor(i/8)][i%8];}).join(""),found=wordTargets.find(function(w){return (w===letters||w.split("").reverse().join("")===letters)&&wordFound.indexOf(w)<0;});
  if(found){wordFound.push(found);wordSelection=[];renderWordSearch();wordStatus.textContent="Found "+found+"! "+wordFound.length+" of 5 words discovered.";if(wordFound.length===wordTargets.length){wordFinished=true;if(wordTimer)clearInterval(wordTimer);var s=stats();s.wordSearchCompleted=(Number(s.wordSearchCompleted)||0)+1;saveStats(s);paintCounts();wordStatus.textContent="Excellent! You found all five words in "+(wordTime?wordTime.textContent:"")+".";}return;}
  wordStatus.textContent="That selection is not a remaining word. Tap its letters in order, then check again.";
 }
 document.getElementById("wordsearch-check").addEventListener("click",checkWordSearch);
 document.getElementById("wordsearch-reset").addEventListener("click",newWordPuzzle);
 var clearWordSelection=document.getElementById("wordsearch-clear-selection");if(clearWordSelection)clearWordSelection.addEventListener("click",function(){wordSelection=[];renderWordSearch();wordStatus.textContent="Selection cleared. Your puzzle and timer are unchanged.";});
 newWordPuzzle();
 var symbols=["📰","🧠","🗞️","🌍"],deck=[],opened=[],matched=[],moves=0,locked=false,memoryMismatchTimer=null,memoryGrid=document.getElementById("memory-grid");
 function renderMemory(){memoryGrid.replaceChildren();deck.forEach(function(symbol,i){var b=make("button",opened.indexOf(i)>=0||matched.indexOf(i)>=0?symbol:"?");b.type="button";b.className="memory-card";b.setAttribute("aria-label",b.textContent==="?"?"Hidden card":symbol);if(matched.indexOf(i)>=0){b.classList.add("matched");b.disabled=true;}else b.addEventListener("click",function(){flipMemory(i);});memoryGrid.appendChild(b);});}
 function newMemory(){if(memoryMismatchTimer){clearTimeout(memoryMismatchTimer);memoryMismatchTimer=null;}deck=shuffle(symbols.concat(symbols));opened=[];matched=[];moves=0;locked=false;document.getElementById("memory-moves").textContent="0";document.getElementById("memory-pairs").textContent="0";document.getElementById("memory-status").textContent="Choose two cards to find a matching pair.";renderMemory();}
 function flipMemory(i){if(locked||opened.indexOf(i)>=0||matched.indexOf(i)>=0)return;opened.push(i);renderMemory();if(opened.length===2){moves++;document.getElementById("memory-moves").textContent=String(moves);var a=opened[0],b=opened[1];if(deck[a]===deck[b]){matched.push(a,b);opened=[];document.getElementById("memory-pairs").textContent=String(matched.length/2);renderMemory();if(matched.length===8){var s=stats();s.memoryCompleted=(Number(s.memoryCompleted)||0)+1;saveStats(s);paintCounts();document.getElementById("memory-status").textContent="Perfect match! Completed in "+moves+" moves.";}else document.getElementById("memory-status").textContent="A match! Find the next pair.";}else{locked=true;document.getElementById("memory-status").textContent="Not a match. Try again.";memoryMismatchTimer=setTimeout(function(){opened=[];locked=false;memoryMismatchTimer=null;renderMemory();},850);}}}
 document.getElementById("memory-new").addEventListener("click",newMemory);newMemory();
 paintCounts();paintCompletedFallback();newPuzzle();
 function paintCompletedFallback(){if(completedEl)completedEl.textContent=Number(stats().sudokuCompleted)||0;}
}
function start(){try{boot();}catch(e){var out=document.getElementById("game-completions");if(out)out.textContent="The games could not start: "+(e&&e.message||"Please refresh the page.");if(window.console&&console.error)console.error("IronTeal Mind Games startup failed",e);}}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();
})();