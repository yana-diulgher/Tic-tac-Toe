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
let currentRelationship="none", online=true, readCalls=[], sent=[], messages=[{id:1,sender:2,body:"Hello\nthere",created:"2026-12-21 12:00:00"}];
const contact={id:2,username:"Bob",rating:5,created_at:"2026-12-01 10:00:00",image:null,online:true};
let ctx;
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
 else if(u.pathname.endsWith("/friends"))payload={friends:[]};
 else if(u.pathname.endsWith("/conversations"))payload={contacts:[]};
 else payload={rooms:[]};
 return {ok:true,status:200,json:async()=>payload}
};
ctx=vm.createContext({document:{getElementById:id=>nodes[id],querySelectorAll:()=>[],querySelector:()=>null,createElement:el,addEventListener(){},visibilityState:"visible",hasFocus:()=>true},window:{addEventListener(){}},location:{href:"http://localhost:4000/online?tab=chat",search:"?tab=chat"},history:{replaceState(){}},URL,URLSearchParams,fetch,AbortSignal, console,setInterval(){},queueMicrotask,clearTimeout,setTimeout});
vm.runInContext(fs.readFileSync(path.join(root,"js/online.js"),"utf8"),ctx);
(async ()=>{
 await new Promise(r=>setImmediate(r));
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
