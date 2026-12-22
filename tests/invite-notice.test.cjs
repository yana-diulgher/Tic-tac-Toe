'use strict';
// Regression: joining from notifications must not refresh the old page.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../front-end/js/profile.js'),'utf8');
const flush=()=>new Promise(r=>setImmediate(r));
const player={id:2,username:'Guest',rating:0,created_at:'2026-12-22 12:00:00'};
const invite={id:15,kind:'invite',body:'Приглашение',created:'2026-12-22 12:00:00',room:'AB CD'};
function setup({joinFailure=null,cleanupFailure=false,kind='invite'}={}){
  const nodes=new Map(),events={},intervals=[],calls=[],navigations=[],warnings=[];
  let items=[{...invite,kind,sender:1}];
  function makeNode(tag='div'){
    return {tag,children:[],textContent:'',open:false,hidden:false,disabled:false,
      close(){this.open=false;},showModal(){this.open=true;},
      replaceChildren(){this.children=[];this.textContent='';},
      append(...children){this.children.push(...children);},
      setAttribute(){},addEventListener(){}};
  }
  const node=id=>{if(!nodes.has(id))nodes.set(id,makeNode());return nodes.get(id);};
  const document={getElementById:node,createElement:makeNode};
  const window={addEventListener:(name,fn)=>events[name]=fn,tttRealtime:{connected:true,start(){},stop(){}}};
  const location={origin:'https://tic-tac-toe-hjdw.onrender.com',pathname:'/profile',search:'',assign(v){navigations.push(v);}};
  function response(data,status=200){return {ok:status>=200&&status<300,status,json:async()=>data};}
  const context={document,location,window,navigator:{onLine:true},URLSearchParams,Date,history:{replaceState(){}},
    setInterval:f=>intervals.push(f),setTimeout,clearTimeout,AbortController,queueMicrotask,localStorage:{getItem(){return null;},setItem(){},removeItem(){}},
    tttConnectionDialog:(...args)=>warnings.push(args),tttFetch:async()=>response({profile:player}),
    alert:()=>{throw Error('Unexpected native JavaScript alert');},
    fetch:async(url,opts)=>{
      const action=url.split('/').at(-1);calls.push(action);
      if(action==='notifications'){
        if(navigations.length)throw TypeError('Failed to fetch');
        return response({items:items.slice()});
      }
      if(action==='profile')return response({profile:player});
      if(action==='unread')return response({count:0});
      if(action==='join'){
        // Simulate the WebSocket invalidation that arrives while joining.
        events['ttt:refresh']();
        if(joinFailure==='network')throw TypeError('Failed to fetch');
        if(joinFailure==='closed')return response({error:'Комната закрыта'},400);
        return response({ok:true});
      }
      if(action==='notification_delete'){
        events['ttt:refresh']();
        if(cleanupFailure)throw TypeError('Failed to fetch');
        items=[];
        return response({ok:true});
      }
      if(action==='accept'||action==='reject')return response({ok:true});
      throw Error('Unexpected request: '+url);
    }};
  vm.runInNewContext(source,context);
  return {node,calls,navigations,warnings,events,intervals,async open(){
    await flush();
    await node('noticeOpen').onclick();await flush();
    return node('notices').children[0].children.filter(x=>x.tag==='button');
  }};
}
(async()=>{
  const good=setup();const [join]=await good.open();
  assert.equal(join.textContent,'Присоединиться');
  const before=good.calls.filter(x=>x==='notifications').length;
  await Promise.all([join.onclick(),join.onclick()]);
  good.events['ttt:refresh']();good.intervals.forEach(fn=>fn());await flush();
  assert.deepEqual(good.navigations,['/online?room=AB%20CD']);
  assert.equal(good.calls.filter(x=>x==='join').length,1);
  assert.equal(good.calls.filter(x=>x==='notification_delete').length,1);
  assert.equal(good.calls.filter(x=>x==='notifications').length,before,'no notification GET during or after navigation');
  assert.equal(good.node('noticeDialog').open,false);
  assert.deepEqual(good.warnings,[]);
  const cleanup=setup({cleanupFailure:true});const [j2]=await cleanup.open();await j2.onclick();
  assert.deepEqual(cleanup.navigations,['/online?room=AB%20CD'],'confirmed join survives failed notification cleanup');
  const unavailable=setup({joinFailure:'network'});const [j3]=await unavailable.open();await j3.onclick();
  assert.equal(unavailable.navigations.length,0);
  assert.equal(unavailable.node('noticeDialog').open,true);
  assert.match(unavailable.node('noticeError').textContent,/Нет связи с игровым сервером/);
  assert.equal(j3.disabled,false);
  const closed=setup({joinFailure:'closed'});const [j4]=await closed.open();await j4.onclick();
  assert.equal(closed.node('noticeError').textContent,'Комната закрыта');
  assert.equal(closed.navigations.length,0);
  const friend=setup({kind:'friend'});const [accept]=await friend.open();await accept.onclick();await flush();
  assert(friend.calls.includes('accept'));
  assert.equal(friend.navigations.length,0);
  assert.equal(friend.node('notices').textContent,'Нет уведомлений');
  console.log('PASS: invite join, duplicate click, WebSocket race, cleanup failure, localized network/server errors, friend action refresh');
})().catch(error=>{console.error(error);process.exitCode=1;});
