'use strict';
// Run from any directory: node tests/native-client.test.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {Room,parseCode,privateIP,requestPeer,LanClient}=require('../desktop/lan-host');
const {setup,LOCAL,validateURL}=require('../desktop/client-server');
const http=require('node:http');
const {result,choose}=require('../front-end/js/offline');
const guest='a'.repeat(32),outsider='b'.repeat(32);
async function run(){
 const r=new Room(),host=r.x,req=(t,a,i)=>r.apply({secret:r.secret,token:t,action:a,index:i});
 assert.equal(req(host,'state').ready,false);assert.throws(()=>req(host,'move',0));assert.equal(req(guest,'join').mark,'O');assert.equal(req(host,'state').ready,true);assert.throws(()=>req(outsider,'join'));assert.throws(()=>req(guest,'move',1));assert.throws(()=>r.apply({secret:'wrong',action:'state',token:host}));
 [[host,0],[guest,3],[host,1],[guest,4],[host,2]].forEach(([t,i])=>req(t,'move',i));assert.equal(req(guest,'state').winner,'X');assert.equal(req(host,'state').score.X,1);assert.throws(()=>req(host,'move',6));
 assert.equal(req(guest,'reset').winner,null);assert.equal(req(host,'state').score.X,1);req(guest,'leave');assert.equal(req(host,'state').ready,false);
 const draw=new Room();const ask=(t,a,i)=>draw.apply({token:t,secret:draw.secret,action:a,index:i});ask(guest,'join');[0,1,2,4,3,5,7,6,8].forEach((i,j)=>ask(j%2?guest:draw.x,'move',i));assert.equal(ask(draw.x,'state').winner,'draw');assert.equal(ask(draw.x,'state').score.draw,1);
 assert(privateIP('10.32.159.55'));assert(privateIP('192.168.1.7'));assert(!privateIP('8.8.8.8'));assert(!privateIP('127.0.0.1'));assert.equal(parseCode('192.168.1.7:43809/ABCDEF0123').secret,'ABCDEF0123');assert.throws(()=>parseCode('8.8.8.8:43809/ABCDEF0123'));
 assert.equal(validateURL('https://game.example.com/'),'https://game.example.com');assert.throws(()=>validateURL('http://8.8.8.8',true));assert.throws(()=>validateURL('http://192.168.1.1'));assert.equal(validateURL('http://192.168.1.1:4000',true),'http://192.168.1.1:4000');assert.throws(()=>validateURL('https://game.example.com/login'));assert.throws(()=>validateURL('https://name:pass@game.example.com'));assert.throws(()=>validateURL(LOCAL,true));
 assert.equal(result(['X','X','X','','','','','','']).winner,'X');assert.equal(choose(['O','O','','X','X','','','',''],'hard'),2);
 // Exercise the actual peer transport on loopback. Private-address validation is tested separately above.
 const transportRoom=new Room();const peerServer=net.createServer(s=>{let b='';s.on('data',d=>{b+=d;if(b.includes('\n')){try{s.end(JSON.stringify(transportRoom.apply(JSON.parse(b.trim())))+'\n');}catch(e){s.end(JSON.stringify({error:e.message})+'\n');}}});});
 await new Promise((res,rej)=>{peerServer.once('error',rej);peerServer.listen(0,'127.0.0.1',res);});
 try{const peer={ip:'127.0.0.1',port:peerServer.address().port,secret:transportRoom.secret};const j=await requestPeer(peer,{secret:peer.secret,token:guest,action:'join'});assert.equal(j.mark,'O');assert.equal(j.ready,true);await assert.rejects(requestPeer(peer,{secret:peer.secret,token:guest,action:'move',index:0}));}finally{await new Promise(r=>peerServer.close(r));}
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ttt-native-'));
 let healthy=true;
 const shared=http.createServer((req,res)=>{if(req.url!=='/api/health'||!healthy){res.writeHead(503);res.end('Unavailable');return;}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({app:'Tic-Tac-Toe'}));});
 await new Promise(r=>shared.listen(0,'127.0.0.1',r));
 const defaultURL='http://127.0.0.1:'+shared.address().port;
 const configFile=path.join(dir,'server.json');fs.writeFileSync(configFile,JSON.stringify({serverUrl:'https://old.example.com'}));
 const local=setup({front:path.join(__dirname,'../front-end'),configFile,defaultURL,allowTest:true});await local.start();
 try{
  for(const [page,needle] of [['/profile','profile.js?v=24'],['/game','offline.js'],['/lan','native-lan.js'],['/css/profile.css','.profile-screen']]){const response=await fetch(LOCAL+page);assert.equal(response.status,200);assert((await response.text()).includes(needle));}
  assert.equal((await fetch(LOCAL+'/api/me')).status,404);
  const post=(p,v,origin=LOCAL)=>fetch(LOCAL+p,{method:'POST',headers:{'Content-Type':'application/json','Origin':origin},body:JSON.stringify(v)});
  assert.equal((await post('/native/config',{serverUrl:'https://game.example.com'})).status,405);
  assert.equal(local.serverUrl,defaultURL); // old config cannot override the bundled URL
  const online=()=>fetch(LOCAL+'/native/status').then(r=>r.json());
  assert.deepEqual(await online(),{online:true,serverUrl:defaultURL});
  healthy=false;assert.deepEqual(await online(),{online:false,serverUrl:defaultURL});
  healthy=true;assert.equal((await online()).online,true);
  const profile=await fetch(LOCAL+'/profile').then(r=>r.text());
  assert.equal(profile,fs.readFileSync(path.join(__dirname,'../front-end/html/profile.html'),'utf8'));
  assert(!profile.includes('Войти в сеть')&&!profile.includes('serverDialog'));
  assert(profile.includes('Уведомления')&&profile.includes('Войти / регистрация'));
  assert.equal((await (await post('/native/lan',{action:'state'})).json()).idle,true);
  assert.equal((await post('/native/lan',{action:'join',code:'8.8.8.8:43809/ABCDEF0123'})).status,400);
  assert.equal((await post('/native/lan',{action:'leave'})).status,200);
 }finally{await local.close();await new Promise(r=>shared.close(r));fs.rmSync(dir,{recursive:true,force:true});}
 console.log('PASS: offline engine, LAN rules, room authorization, peer transport, URL validation, loopback HTTP UI/API and origin guard');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
