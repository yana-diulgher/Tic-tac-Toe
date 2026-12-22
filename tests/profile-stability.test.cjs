'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../front-end/js/profile.js'),'utf8');
const flush=()=>new Promise(r=>setImmediate(r));
const SERVER='https://tic-tac-toe-hjdw.onrender.com',LOCAL='http://127.0.0.1:43808';
const player={id:15,username:'Alice',rating:30,created_at:'2026-12-22 12:00:00'};
function fixture({origin=SERVER,online=true,search='',fail=false,localReady=true}={}){
  const nodes=new Map(),events={},intervals=[],navigations=[],timers=new Map(),written=[];let seq=0,avatarChanges=0,stored=null,release;
  let gate=new Promise(resolve=>release=resolve);
  function makeNode(id){
    let value=id==='connectionState'?'ПРОВЕРКА ПОДКЛЮЧЕНИЯ':'';
    return {get textContent(){return value;},set textContent(v){value=v;if(id==='connectionState')written.push(v);},children:[],open:false,hidden:false,close(){this.open=false;},showModal(){this.open=true;},replaceChildren(){this.children=[];if(id==='avatar')avatarChanges++;},append(...v){this.children.push(...v);},setAttribute(){},addEventListener(){}};
  }
  const node=id=>{if(!nodes.has(id))nodes.set(id,makeNode(id));return nodes.get(id);};
  const navigator={onLine:online};
  const document={getElementById:node,createElement:makeNode,querySelectorAll(){return[];}};
  const context={document,window:{addEventListener:(k,f)=>events[k]=f,tttRealtime:{connected:true,start(){},stop(){}}},location:{origin,search,pathname:'/profile',assign(v){navigations.push(v);}},navigator,URLSearchParams,AbortController,history:{replaceState(){}},queueMicrotask,setInterval(fn){intervals.push(fn);},setTimeout(fn){const id=++seq;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},localStorage:{getItem(){return stored;},setItem(k,v){stored=v;},removeItem(){stored=null;}},tttConnectionDialog(){},
    tttFetch:async()=>{await gate;if(fail)throw TypeError('Timeout');return {ok:true,status:200,json:async()=>({profile:{...player}})};},
    fetch:async(url)=>{await gate;if(url==='/native/status')return{ok:true,json:async()=>({online:localReady,serverUrl:SERVER})};
      const action=url.split('/').pop();
      const data=action==='profile'?{profile:{...player,image:'data:image/jpeg;base64,FAKE'}}:action==='unread'?{count:0}:{items:[]};
      return {ok:true,json:async()=>data};
    }};
  vm.runInNewContext(source,context);
  return {node,written,navigations,events,timers,navigator,release,setFail:f=>fail=f,avatarChanges:()=>avatarChanges,refresh:()=>intervals.at(-1)()};
}
(async()=>{
  const remote=fixture();
  assert.equal(remote.node('connectionState').textContent,'ПРОВЕРКА ПОДКЛЮЧЕНИЯ');
  assert.deepEqual(remote.written,[]);
  remote.release();await flush();
  assert.equal(remote.node('connectionState').textContent,'ЛИЧНЫЙ КАБИНЕТ · СЕТЬ');
  assert.equal(remote.node('nickname').textContent,'Alice');
  const av=remote.avatarChanges();
  await remote.refresh();await flush();assert.equal(remote.avatarChanges(),av,'same image not rebuilt');
  remote.setFail(true);await remote.refresh();assert.equal(remote.node('connectionState').textContent,'ЛИЧНЫЙ КАБИНЕТ · СЕТЬ','single timeout is not offline');
  remote.setFail(false);
  for(const [id,fn] of [...remote.timers]){remote.timers.delete(id);fn();}await flush();
  assert.equal(remote.node('connectionState').textContent,'ЛИЧНЫЙ КАБИНЕТ · СЕТЬ');
  assert(!remote.written.some(v=>v.includes('ОФЛАЙН')));
  remote.setFail(true);await remote.refresh();
  for(const [id,fn] of [...remote.timers]){remote.timers.delete(id);fn();}await flush();
  assert.equal(remote.node('connectionState').textContent,'ГОСТЕВОЙ РЕЖИМ · ОФЛАЙН','confirmed outage shows guest');
  remote.setFail(false);remote.events.online();await flush();
  assert.equal(remote.node('connectionState').textContent,'ЛИЧНЫЙ КАБИНЕТ · СЕТЬ');
  const local=fixture({origin:LOCAL});assert.deepEqual(local.written,[]);
  local.release();await flush();assert.deepEqual(local.navigations,[SERVER+'/profile']);assert.deepEqual(local.written,[]);
  const guest=fixture({origin:LOCAL,localReady:false});guest.release();await flush();assert.equal(guest.node('connectionState').textContent,'ГОСТЕВОЙ РЕЖИМ · ОФЛАЙН');
  console.log('PASS: neutral initial profile, no guest flash during successful connection, retries on temporary timeout, actual offline fallback and stable avatar');
})().catch(e=>{console.error(e);process.exitCode=1;});
