const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
let observer;
function node(id, h=40) {
  const classes = new Set();
  return {id, children:[], isConnected:true, height:h, clientHeight:130, textContent:"",
    append(...n){this.children.push(...n);},
    replaceChildren(...n){this.children=n;},
    getBoundingClientRect(){return {height:this.height};},
    setAttribute(){},
    classList:{toggle(c,b){if(b) classes.add(c);else classes.delete(c);},remove(c){classes.delete(c);},contains(c){return classes.has(c);}}
  };
}
const list=node('list'), controls=node('controls');
list.parentElement={querySelector:()=>controls};
const ctx=vm.createContext({window:{},document:{getElementById:()=>list,createElement:()=>node()},getComputedStyle:()=>({rowGap:"5px"}),ResizeObserver:class{constructor(fn){observer=fn}observe(){}},requestAnimationFrame:fn=>{fn();return 1},cancelAnimationFrame(){}});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../front-end/js/pager.js'),'utf8'),ctx);
const populate=n=>list.replaceChildren(...Array.from({length:n},(_,i)=>node(String(i))));
populate(8);
ctx.window.tttPaginate('list');
assert.deepEqual(list.children.map(n=>n.id),['0','1','2']);
assert.equal(controls.children[1].textContent,'1 / 3');
controls.children[2].onclick();
assert.deepEqual(list.children.map(n=>n.id),['3','4','5']);
assert.equal(controls.children[1].textContent,'2 / 3');
populate(8);ctx.window.tttPaginate('list');
assert.deepEqual(list.children.map(n=>n.id),['3','4','5']);
list.clientHeight=85;observer();
assert.deepEqual(list.children.map(n=>n.id),['2','3']);
assert.equal(controls.children[1].textContent,'2 / 4');
populate(1);ctx.window.tttPaginate('list');
assert.deepEqual(list.children.map(n=>n.id),['0']);
assert(!controls.classList.contains('has-pages'));
console.log('PASS: list pagination, navigation, refresh, resizing and page clamp');
