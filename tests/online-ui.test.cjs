const assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
const root=path.join(__dirname,"../front-end");
const html=fs.readFileSync(path.join(root,"html/online.html"),"utf8");
const ids=Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
function el(){
 const classes=new Set(), events={};
 return {className:"",dataset:{},style:{},value:"",hidden:false,open:false,disabled:false,textContent:"",childNodes:[],scrollHeight:20,scrollTop:0,clientHeight:20,attrs:{},
  append(...items){this.childNodes.push(...items)},replaceChildren(...items){this.childNodes=items;this.textContent=""},
  classList:{toggle(name,yes){if(yes)classes.add(name);else classes.delete(name)},remove(n){classes.delete(n)},contains(n){return classes.has(n)}},
  addEventListener(name,fn){events[name]=fn},showModal(){this.open=true},close(){this.open=false;events.close?.()},setAttribute(n,v){this.attrs[n]=v},
  focus(){},click(){return this.onclick?.()}
 };
}
const nodes=Object.fromEntries(ids.map(id=>[id,el()]));
nodes.chatAvatarMenu.hidden=true;
nodes.inviteDialog.querySelector=()=>el();
let currentRelationship="none", online=true, readCalls=[], sent=[], messages=[{id:1,sender:2,body:"Hello\nthere",created:"2026-12-21 12:00:00"}];
const contact={id:2,username:"Bob",rating:5,created_at:"2026-12-01 10:00:00",image:null,online:true};
let ctx; const code="AABBCCDD"; const writes=[]; let currentMark="X"; let opponentJoined=false, roomClosed=false, closedBy=null, closeReason=null;
const fetch=async (url,opts={})=>{
 const u=new URL(url,"http://localhost:4000");
 let payload;
 const data=opts.body?JSON.parse(opts.body):{};
 if(u.pathname==="/api/me")payload={profile:{id:1}};
 else if(u.pathname.endsWith("/profile"))payload={profile:{...contact,online},relationship:currentRelationship};
 else if(u.pathname.endsWith("/messages"))payload={messages,online};
 else if(u.pathname.endsWith("/read")){readCalls.push(data);payload={};}
 else if(u.pathname.endsWith("/send")){sent.push(data);payload={};}
 else if(u.pathname.endsWith("/friend")){currentRelationship="outgoing";payload={};}
 else if(u.pathname.endsWith("/remove")){currentRelationship="none";payload={};}
 else if(u.pathname.endsWith("/friends"))payload={friends:[{id:2,username:"Bob",accepted:1,image:"data:image/jpeg;base64,friend-photo"}]};
 else if(u.pathname.endsWith("/room"))payload={closed_by:closedBy,close_reason:closeReason,room:{closed:roomClosed?1:0,host:1,guest:opponentJoined?2:null,started:0,ready_x:1,ready_o:0,board:'["","","","","","","","",""]',turn:"X",result:null}, mark:currentMark, score:{X:3,O:2,draw:1}, names:[{id:1,username:"Alice"},{id:2,username:"Bob"}]};
 else if(u.pathname.endsWith("/invite") || u.pathname.endsWith("/leave")){writes.push({action:u.pathname.split("/").at(-1),data});payload={};}
 else if(u.pathname.endsWith("/conversations"))payload={contacts:[
   {id:2,username:"Bob",online:true,unread:1,image:"data:image/jpeg;base64,test-photo"},
   {id:3,username:"Carol",online:false,unread:0,image:null}
 ]};
 else if(u.pathname.endsWith("/users"))payload={users:[{id:2,username:"Bob",image:"data:image/jpeg;base64,friend-photo"},{id:3,username:"Carol",image:null}]};
 else if(u.pathname.endsWith("/history"))payload={history:[
  {x:1,o:2,player_x:"Alice",player_o:"Bob",result:"X",rating_delta:10,ranked:1,created:"2026-12-21 20:15:42"},
  {x:2,o:1,player_x:"Bob",player_o:"Alice",result:"X",rating_delta:-5,ranked:1,created:"2026-12-21 20:15:42"},
  {x:1,o:2,player_x:"Alice",player_o:"Bob",result:"draw",rating_delta:3,ranked:1,created:"2026-12-21 20:15:42"},
  {x:1,o:2,player_x:"Alice",player_o:"Bob",result:"X",rating_delta:0,ranked:0,created:"2026-12-21 20:15:42"},
  {x:1,o:2,player_x:"Alice",player_o:"Bob",result:"X",rating_delta:null,ranked:1,created:"2026-12-21 20:15:42"}
 ]};
 else if(u.pathname.endsWith("/rating"))payload={rating:[
   {id:1,username:"Alice",score:20},{id:2,username:"Bob",score:15},
   {id:3,username:"Carol",score:10},{id:4,username:"Dora",score:5}
 ]};
 else payload={rooms:[]};
 return {ok:true,status:200,json:async()=>payload}
};
ctx=vm.createContext({document:{getElementById:id=>nodes[id],querySelectorAll:()=>[],querySelector:()=>null,createElement:el,addEventListener(){},visibilityState:"visible",hasFocus:()=>true},window:{addEventListener(){}},location:{href:"http://localhost:4000/online?room="+code,search:"?room="+code},history:{replaceState(_a,_b,url){ctx.location.href=String(url);ctx.location.search=new URL(url).search;}},URL,URLSearchParams,fetch,AbortSignal, console,setInterval(){},queueMicrotask,clearTimeout,setTimeout});
vm.runInContext(fs.readFileSync(path.join(root,"js/online.js"),"utf8"),ctx);
(async ()=>{
 await new Promise(r=>setImmediate(r));
 assert.equal(vm.runInContext("tab",ctx),"room");
 assert.equal(vm.runInContext("code",ctx),code);
 assert.equal(nodes.ready.disabled,true);
 assert.equal(nodes.myName.textContent,"Alice");
 assert.equal(nodes.myRole.textContent,"X");
 assert.equal(nodes.opName.textContent,"???");
 assert(nodes.myReadyLamp.classList.contains("ready"));
 assert(nodes.opReadyLamp.classList.contains("absent"));
 assert.equal(nodes.myScore.textContent,"3");
 assert.equal(nodes.opScore.textContent,"2");
 await nodes.invite.click();
 assert(nodes.inviteDialog.open);
 await nodes.inviteList.childNodes[0].childNodes[1].click();
 assert.deepEqual(writes[0],{action:"invite",data:{code,user:2}});
 opponentJoined=true; currentMark="O";
 await vm.runInContext("refresh()",ctx);
 assert.equal(nodes.myName.textContent,"Bob");
 assert.equal(nodes.myRole.textContent,"O");
 assert.equal(nodes.opName.textContent,"Alice");
 assert.equal(nodes.opRole.textContent,"X");
 assert(!nodes.myReadyLamp.classList.contains("ready"));
 assert(!nodes.myReadyLamp.classList.contains("absent"));
 assert(nodes.opReadyLamp.classList.contains("ready"));
 assert.equal(nodes.myScore.textContent,"2");
 assert.equal(nodes.opScore.textContent,"3");
 assert.equal(nodes.drawScore.textContent,"1");
 console.log("PASS: relative players, roles, gray/red/green readiness, mirrored score");
 vm.runInContext('show("friends")',ctx);
 assert(new URL(ctx.location.href).searchParams.has("room"));
 vm.runInContext('show("lobbies")',ctx);
 assert.equal(vm.runInContext("tab",ctx),"room");
 await nodes.leave.click();
 assert.equal(vm.runInContext("tab",ctx),"lobbies");
 assert(!new URL(ctx.location.href).searchParams.has("room"));
 console.log("PASS: online room restore, friend chooser, tab return and leave");
 await new Promise(r=>setImmediate(r));
 // Opponent leaves: room panel is removed, URL and state are cleared,
 // and the other player sees a message, rather than waiting forever.
 for(const [subtab,reason] of [["room","leave"],["friends","timeout"]]){
  roomClosed=false;
  vm.runInContext('code="AABBCCDD";show("'+subtab+'")',ctx);
  await new Promise(r=>setImmediate(r));
  roomClosed=true;closedBy=2;closeReason=reason;
  await vm.runInContext("refresh()",ctx);
  await new Promise(r=>setImmediate(r));
  assert.equal(vm.runInContext("tab",ctx),"lobbies");
  assert.equal(vm.runInContext("code",ctx),"");
  assert(!new URL(ctx.location.href).searchParams.has("room"));
  assert(nodes.room.hidden&&!nodes.lobbies.hidden);
  assert.equal(nodes.board.childNodes.length,0);
  assert.match(nodes.status.textContent,reason==="leave"?/Соперник вышел/:/Соперник потерял подключение/);
 }
 roomClosed=false;closedBy=null;closeReason=null;
 console.log("PASS: closed-room reconciliation returns opponent to lobbies, including when viewing friends");
 await new Promise(r=>setImmediate(r));
 vm.runInContext('show("chat")',ctx);
 await new Promise(r=>setImmediate(r));
 const contacts=nodes.chatlist.childNodes;
 assert.equal(contacts.length,2);
 assert.equal(contacts[0].childNodes[0].childNodes[0].src,"data:image/jpeg;base64,test-photo");
 assert(contacts[1].childNodes[0].classList.contains("default-avatar"));
 assert.equal(contacts[0].childNodes[1].textContent,"Bob · В сети · ✉ 1");
 vm.runInContext('show("rating")',ctx);
 await new Promise(r=>setImmediate(r));
 const ranked=nodes.leaders.childNodes;
 assert.equal(ranked.length,4);
 for (let i=0;i<3;i++){
  assert(ranked[i].classList.contains("top-leader"));
  assert.equal(ranked[i].childNodes[0].childNodes[1].className,"leader-nick");
  assert.equal(ranked[i].childNodes[0].childNodes[1].textContent,["Alice","Bob","Carol"][i]);
 }
 assert(!ranked[3].classList.contains("top-leader"));
 assert.equal(ranked[3].childNodes[0].textContent,"4. Dora — 5");
 console.log("PASS: contact avatar/default avatar and exactly top three nickname highlights");
 vm.runInContext('show("friends")',ctx);
 await new Promise(r=>setImmediate(r));
 assert.equal(nodes.friendlist.childNodes[0].childNodes[0].childNodes[0].src,"data:image/jpeg;base64,friend-photo");
 nodes.search.value="Bo";
 await vm.runInContext("searchPeople()",ctx);
 assert.equal(nodes.results.childNodes[0].childNodes[0].childNodes[0].src,"data:image/jpeg;base64,friend-photo");
 assert(nodes.results.childNodes[1].childNodes[0].classList.contains("default-avatar"));
 vm.runInContext('show("history")',ctx);
 await new Promise(r=>setImmediate(r));
 const hist=nodes.matches.childNodes;
 assert.equal(hist.length,5);
 assert(hist[0].classList.contains("match-win"));
 assert.equal(hist[0].childNodes[0].textContent,"+10");
 assert(hist[0].childNodes[0].classList.contains("points-positive"));
 assert(hist[1].classList.contains("match-loss"));
 assert.equal(hist[1].childNodes[0].textContent,"-5");
 assert(hist[1].childNodes[0].classList.contains("points-negative"));
 assert.equal(hist[1].childNodes[1].childNodes[0].childNodes[0].textContent,"O");
 assert.equal(hist[1].childNodes[1].childNodes[0].childNodes[1].textContent,"Alice");
 assert.equal(hist[1].childNodes[1].childNodes[2].childNodes[1].textContent,"Bob");
 assert(hist[2].classList.contains("match-draw"));
 assert.equal(hist[2].childNodes[0].textContent,"+3");
 assert.equal(hist[3].childNodes[0].textContent,"0");
 assert.equal(hist[4].childNodes[0].textContent,"—");
 assert.equal(hist[0].childNodes[2].dateTime,"2026-12-21T20:15:42.000Z");
 console.log("PASS: friends search avatars and relative match history colors, actual signed points, date");
 await vm.runInContext("openChat(2)",ctx);
 assert.equal(nodes.chatname.textContent,"Bob");
 assert.equal(nodes.chatPresence.textContent,"В сети");
 assert(nodes.chatAvatar.classList.contains("default-avatar"));
 assert(nodes.chatDialog.open);
 assert.deepEqual(readCalls,[{user:2,through:1}]);
 assert.equal(nodes.chatmessages.childNodes.length,1);
 nodes.chatAvatar.click();assert(!nodes.chatAvatarMenu.hidden);
 nodes.viewChatAvatar.click();assert(nodes.avatarPreview.open);
 assert(nodes.avatarPreviewImage.classList.contains("default-avatar"));
 nodes.avatarPreview.close();
 nodes.text.scrollHeight=200;vm.runInContext("sizeInput()",ctx);
 assert.equal(nodes.text.style.height,"122px");assert.equal(nodes.text.style.overflowY,"auto");
 nodes.text.scrollHeight=40;vm.runInContext("sizeInput()",ctx);
 assert.equal(nodes.text.style.height,"42px");
 nodes.text.value="Hello Bob\nsecond line";
 await nodes.send.click();
 assert.deepEqual(sent,[{user:2,body:"Hello Bob\nsecond line"}]);
 assert.equal(nodes.text.value,"");
 online=false;await vm.runInContext("refreshChat()",ctx);
 assert.equal(nodes.chatPresence.textContent,"Не в сети");
 await nodes.viewChatProfile.click();assert(nodes.personDialog.open);
 function buttons(){return nodes.personContent.childNodes.at(-1).childNodes.filter(x=>x.onclick).map(x=>x.textContent)}
 assert.deepEqual(buttons(),["Добавить в друзья","Написать"]);
 currentRelationship="friends";await vm.runInContext("person(2)",ctx);
 assert.deepEqual(buttons(),["Удалить из друзей","Написать"]);
 console.log("PASS: chat header, generic avatar/menu/preview, unread confirmation, resize clamp, multiline send, presence change, profile actions for friend/non-friend.");
})().catch(e=>{console.error(e);process.exit(1)});
