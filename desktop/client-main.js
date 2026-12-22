'use strict';
const {app,BrowserWindow,Menu,dialog}=require('electron');
const path=require('node:path'),fs=require('node:fs');
const {setup,LOCAL,checkSharedServer}=require('./client-server');
let win,local,remoteMode=false,quitting=false,closed=false,loadTimer,homeRequest=0;
function cancelLoad(){clearTimeout(loadTimer);loadTimer=null;}
function armLoad(){cancelLoad();loadTimer=setTimeout(()=>{if(remoteMode&&!quitting){win.webContents.stop();home(true).catch(()=>{});}},6500);}
const lock=app.requestSingleInstanceLock();if(!lock)app.quit();
app.on('second-instance',()=>{if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.focus();}});
async function home(unavailable=false){
  const request=++homeRequest;
  cancelLoad();
  // Decide which profile to display before navigating. When returning from
  // a local game, keep the old page until the correct profile is selected.
  const ready=!unavailable&&await checkSharedServer(local.serverUrl);
  if(request!==homeRequest||quitting||win.isDestroyed())return;
  if(!ready){
    remoteMode=false;
    return win.loadURL(LOCAL+'/profile?unavailable=1');
  }
  remoteMode=true;
  armLoad();
  try{await win.loadURL(local.serverUrl+'/profile');}
  catch(e){if(request===homeRequest&&remoteMode&&!quitting)return home(true);}
}
function routing(event,url){
  let u;try{u=new URL(url);}catch{event.preventDefault();return;}
  if(u.origin===LOCAL){
    if((u.pathname==='/profile'||u.pathname==='/')&&!u.searchParams.has('unavailable')){
      event.preventDefault();
      home().catch(()=>{});
      return;
    }
    ++homeRequest;
    cancelLoad();remoteMode=false;
    return;
  }
  if(local.serverUrl&&u.origin===local.serverUrl){
    ++homeRequest;
    if(['/game','/lan'].includes(u.pathname)){event.preventDefault();cancelLoad();remoteMode=true;win.loadURL(LOCAL+u.pathname+u.search).catch(()=>{});}
    else {remoteMode=true;armLoad();}
    return;
  }
  event.preventDefault();
}
if(lock)app.whenReady().then(async()=>{
  try{
    const root=app.isPackaged?process.resourcesPath:path.join(__dirname,'..');
    let defaultURL='';try{defaultURL=JSON.parse(fs.readFileSync(path.join(root,'release-config.json'),'utf8')).serverUrl||'';}catch{}
    local=setup({front:path.join(root,'front-end'),defaultURL,allowTest:!app.isPackaged});
    await local.start();
    win=new BrowserWindow({width:1200,height:850,minWidth:400,minHeight:600,title:'Tic-Tac-Toe',icon:path.join(root,'front-end','icon-512.png'),autoHideMenuBar:true,backgroundColor:'#c5d2df',show:false,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
    win.webContents.setUserAgent(win.webContents.getUserAgent()+' TicTacToeClient/1.3.1');
    win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',routing);win.webContents.on('will-redirect',routing);
    win.webContents.on('did-finish-load',cancelLoad);
    win.webContents.on('did-navigate',(_e,url,code)=>{if(remoteMode&&url.startsWith(local.serverUrl+'/')&&code>=500)home(true).catch(()=>{});});
    win.webContents.on('did-fail-load',(_e,code,_d,url,main)=>{if(main&&code!==-3&&url.startsWith('http')&&!url.startsWith(LOCAL))home(true).catch(()=>{});});
    win.webContents.on('render-process-gone',()=>{if(!quitting)home().catch(()=>{});});
    Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Игра',submenu:[{label:'Мой профиль',click:()=>home().catch(()=>{})},{type:'separator'},{role:'quit',label:'Выход'}]},{label:'Вид',submenu:[{role:'togglefullscreen',label:'Полный экран'},{role:'reload',label:'Обновить'}]}]));
    win.once('ready-to-show',()=>win.show());
    // Show the correct profile on the first load, without a guest-page flash.
    await home();
  }catch(e){dialog.showErrorBox('Ошибка запуска',e.message);app.quit();}
});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',e=>{quitting=true;if(!local||closed)return;e.preventDefault();local.close().finally(()=>{closed=true;app.quit();});});
