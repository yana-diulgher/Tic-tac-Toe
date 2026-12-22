'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {EventEmitter}=require('node:events');
const source=fs.readFileSync(path.join(__dirname,'../desktop/client-main.js'),'utf8');
const SERVER='https://tic-tac-toe-hjdw.onrender.com',LOCAL='http://127.0.0.1:43808';
const flush=()=>new Promise(r=>setImmediate(r));
function fixture({available=true,badLoad=false}={}){
  const loads=[],events={},alerts=[];let window,menu,checks=0,boot;
  const app=new EventEmitter();app.requestSingleInstanceLock=()=>true;app.whenReady=()=>Promise.resolve();app.quit=()=>{};app.isPackaged=false;
  class BrowserWindow extends EventEmitter{
    constructor(){super();window=this;this.webContents=new EventEmitter();Object.assign(this.webContents,{getUserAgent:()=>'',setUserAgent(){},session:{setPermissionRequestHandler(){}},setWindowOpenHandler(){},stop(){}});}
    isDestroyed(){return false;}
    show(){}
    async loadURL(url){loads.push(url);if(badLoad&&url.startsWith(SERVER))throw Error('unreachable');this.webContents.emit('did-finish-load');}
  }
  const fake={app,BrowserWindow,dialog:{showErrorBox(...args){alerts.push(args);}},Menu:{buildFromTemplate:m=>m,setApplicationMenu:m=>menu=m}};
  const local={serverUrl:SERVER,start:async()=>{},close:async()=>{}};
  const requireFake=name=>name==='electron'?fake:name==='node:fs'?{readFileSync:()=>JSON.stringify({serverUrl:SERVER})}:name==='./client-server'?{setup:()=>local,LOCAL,checkSharedServer:async()=>{checks++;return available;}}:require(name);
  vm.runInNewContext(source,{require:requireFake,__dirname:path.join(__dirname,'../desktop'),URL,setTimeout,clearTimeout,process:{resourcesPath:''}});
  return {loads,alerts,setAvailable:v=>available=v,checks:()=>checks,async navigate(url){let prevented=false;window.webContents.emit('will-navigate',{preventDefault(){prevented=true;}},url);await flush();return prevented;},async home(){menu[0].submenu[0].click();await flush();}};
}
(async()=>{
  const online=fixture();await flush();assert.deepEqual(online.loads,[SERVER+'/profile'],'online startup never loads local guest profile');
  assert.equal(await online.navigate(SERVER+'/game?mode=bot'),true);
  assert.equal(online.loads.at(-1),LOCAL+'/game?mode=bot');
  assert.equal(await online.navigate(LOCAL+'/profile'),true);
  assert.equal(online.loads.at(-1),SERVER+'/profile','return from local match goes directly to network profile');
  online.setAvailable(false);await online.home();assert.equal(online.loads.at(-1),LOCAL+'/profile?unavailable=1');
  assert.equal(await online.navigate(LOCAL+'/game'),false,'local game works when server unavailable');
  const offline=fixture({available:false});await flush();assert.deepEqual(offline.loads,[LOCAL+'/profile?unavailable=1']);
  const failed=fixture({badLoad:true});await flush();assert.deepEqual(failed.loads,[SERVER+'/profile',LOCAL+'/profile?unavailable=1']);
  console.log('PASS: desktop starts and returns directly to the correct profile; failed or unavailable network falls back to offline without intermediate guest flash');
})().catch(e=>{console.error(e);process.exitCode=1;});
