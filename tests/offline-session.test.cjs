'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../front-end/js/offline.js'),'utf8');
function fixture(mode=''){
  const nodes=new Map(),events={},timers=new Map();let seq=0,storageAccess=0;
  const create=()=>({textContent:'',hidden:false,disabled:false,value:'hard',classList:{toggle(){}},setAttribute(){}});
  const cells=Array.from({length:9},create);
  function node(id){if(!nodes.has(id))nodes.set(id,create());return nodes.get(id);}
  const context={document:{getElementById:node,querySelectorAll:()=>cells,querySelector:()=>node('winner'),title:''},location:{search:mode?'?mode='+mode:''},URLSearchParams,window:{addEventListener:(event,fn)=>events[event]=fn},localStorage:{getItem(){storageAccess++;return JSON.stringify({X:99,O:50,draw:25});},setItem(){storageAccess++;}},setTimeout(fn){const id=++seq;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);}};
  vm.runInNewContext(source,context);
  function move(i){assert(!cells[i].disabled);cells[i].onclick();}
  function xwin(){[0,3,1,4,2].forEach(move);}
  return {node,cells,events,move,xwin,timers,storageAccess:()=>storageAccess,score:()=>['scorePlayer1','scorePlayer2','drawPlayers'].map(i=>Number(node(i).textContent))};
}
const f=fixture();assert.deepEqual(f.score(),[0,0,0]);
f.xwin();assert.deepEqual(f.score(),[1,0,0]);
f.node('reset').onclick();assert.deepEqual(f.score(),[1,0,0]);
f.xwin();assert.deepEqual(f.score(),[2,0,0]);
assert.equal(f.storageAccess(),0,'never reads or writes old score storage');
assert.deepEqual(fixture().score(),[0,0,0],'new entry has zero scores');
f.events.pagehide();f.events.pageshow({persisted:true});
assert.deepEqual(f.score(),[0,0,0],'history restoration is a new session');
assert(f.cells.every(c=>!c.textContent));
const b=fixture('bot');
// Play a deterministic match against the hard bot. It cannot lose;
// follow legal first-free moves until the game finishes.
for(let i=0;i<9;i++){
  const next=b.cells.findIndex(c=>!c.disabled);
  if(next<0)break;
  b.move(next);
  for(const [id,fn] of [...b.timers]){b.timers.delete(id);fn();}
}
const hard=b.score();assert.equal(hard.reduce((s,n)=>s+n,0),1);
b.node('reset').onclick();assert.deepEqual(b.score(),hard);
b.node('difficulty').value='easy';b.node('difficulty').onchange();assert.deepEqual(b.score(),[0,0,0]);
b.node('difficulty').value='hard';b.node('difficulty').onchange();assert.deepEqual(b.score(),hard);
assert.deepEqual(fixture('bot').score(),[0,0,0]);
b.events.pageshow({persisted:true});assert.deepEqual(b.score(),[0,0,0]);
console.log('PASS: offline scores persist across rounds only; fresh visit, reload and history restore start at zero, including bot difficulties');
