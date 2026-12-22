'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../front-end/js/profile.js'),'utf8');
const SERVER='https://tic-tac-toe-hjdw.onrender.com';
function fixture({connected=false,available=false,search='?unavailable=1',origin='http://127.0.0.1:43808'}={}){
  const nodes=new Map(),events={},intervals=[],warnings=[],navigations=[];
  const navigator={onLine:connected};
  function node(id){ if(!nodes.has(id))nodes.set(id,{id,textContent:'',open:false,hidden:false,close(){this.open=false;},showModal(){this.open=true;},replaceChildren(){},append(){},setAttribute(){},addEventListener(){}});return nodes.get(id); }
  const links=['/online','/online?tab=friends','/online?tab=chat','/online?tab=rating','/online?tab=history','/game','/game?mode=bot','/lan'].map(href=>({href,getAttribute(){return href;},addEventListener(k,f){this[k]=f;}}));
  const location={origin,search,pathname:'/profile',assign(v){navigations.push(v);}};
  const window={addEventListener:(name,fn)=>events[name]=fn};
  const document={getElementById:node,querySelectorAll(selector){return links.filter(a=>selector.includes('online')?a.href.startsWith('/online'):!a.href.startsWith('/online'));}};
  let requests=0;
  const context={window,navigator,document,location,URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,history:{replaceState(){}},localStorage:{getItem(){return JSON.stringify({username:'OLD_AUTH',id:77,rating:10,created_at:'2026-01-01 00:00:00',validUntil:Date.now()+999999})},setItem(){},removeItem(){}},setInterval:f=>intervals.push(f),tttConnectionDialog:m=>warnings.push(m),tttFetch:async()=>{throw Error('offline')},fetch:async()=>{requests++;return {ok:true,json:async()=>({online:available,serverUrl:SERVER})};}};
  vm.runInNewContext(source,context);
  return {node,links,events,intervals,warnings,navigations,navigator,setAvailable:v=>available=v,requests:()=>requests};
}
const flush=()=>new Promise(r=>setImmediate(r));
(async()=>{
  const f=fixture();
  assert.equal(f.node('nickname').textContent,'Гость');
  assert.equal(f.node('logout').textContent,'Войти / регистрация');
  for(const id of ['noticeOpen','logout','avatarEdit']){f.node(id).onclick();await flush();}
  for(const link of f.links.slice(0,5)){let prevented=false;link.onclick({preventDefault:()=>prevented=true});assert(prevented);await flush();}
  assert.equal(f.warnings.length,8);assert(f.warnings.every(t=>t.includes('LAN')));
  assert.equal(f.navigations.length,0);assert.equal(f.requests(),0);
  assert(f.links.slice(5).every(a=>!a.onclick),'offline and LAN links are not blocked');
  // Wi-Fi connected but Render unreachable.
  f.navigator.onLine=true;f.node('logout').onclick();await flush();
  assert.equal(f.warnings.length,9);assert.equal(f.navigations.length,0);
  f.setAvailable(true);f.events.online();await flush();
  assert.deepEqual(f.navigations,[SERVER+'/profile']);
  const later=fixture({connected:true,available:true});
  later.node('logout').onclick();await flush();
  assert.deepEqual(later.navigations,[SERVER+'/profile?action=login']);
  const other=fixture({connected:true,available:true});
  other.links[1].onclick({preventDefault(){}});await flush();
  assert.deepEqual(other.navigations,[SERVER+'/online?tab=friends']);
  // Remote page: even a previous cached account must not be shown offline.
  const remote=fixture({origin:SERVER});await flush();
  assert.equal(remote.node('nickname').textContent,'Гость');
  assert.equal(remote.node('logout').textContent,'Войти / регистрация');
  await remote.node('noticeOpen').onclick();
  await remote.node('logout').onclick();
  assert.equal(remote.warnings.length,2);
  const remoteUnavailable=fixture({origin:SERVER,connected:true});await flush();
  assert.equal(remoteUnavailable.node('nickname').textContent,'Гость');
  await remoteUnavailable.node('avatarEdit').onclick();assert.equal(remoteUnavailable.warnings.length,1);
  console.log('PASS: unified local guest, all 8 internet controls show offline message, offline/LAN links remain usable, reconnect and cached-profile fallback');
})().catch(e=>{console.error(e);process.exitCode=1;});
