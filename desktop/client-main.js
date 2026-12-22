'use strict';
const {app,BrowserWindow,Menu,dialog}=require('electron');
const path=require('node:path'),fs=require('node:fs');
const {setup,LOCAL}=require('./client-server');
let win,local,remoteMode=false,quitting=false,closed=false,loadTimer;
function cancelLoad(){clearTimeout(loadTimer);loadTimer=null;}
function armLoad(){cancelLoad();loadTimer=setTimeout(()=>{if(remoteMode&&!quitting){win.webContents.stop();home(false,true).catch(()=>{});}},6500);}
const lock=app.requestSingleInstanceLock();if(!lock)app.quit();
app.on('second-instance',()=>{if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.focus();}});
function home(connect=false,unavailable=false){cancelLoad();remoteMode=false;return win.loadURL(LOCAL+'/profile'+(connect?'?connect=1':unavailable?'?unavailable=1':''));}
function online(){if(!local.serverUrl)return home(true);remoteMode=true;armLoad();return win.loadURL(local.serverUrl+'/profile').catch(()=>home(false,true));}
function routing(event,url){
  let u;try{u=new URL(url);}catch{event.preventDefault();return;}
  if(u.origin===LOCAL){
    if(u.pathname==='/profile'&&remoteMode&&new URL(win.webContents.getURL()).origin===LOCAL){event.preventDefault();online();}
    return;
  }
  if(local.serverUrl&&u.origin===local.serverUrl){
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
    local=setup({front:path.join(root,'front-end'),configFile:path.join(app.getPath('userData'),'server.json'),defaultURL,allowTest:!app.isPackaged});
    await local.start();
    win=new BrowserWindow({width:1200,height:850,minWidth:400,minHeight:600,title:'Tic-Tac-Toe',icon:path.join(root,'front-end','icon-512.png'),autoHideMenuBar:true,backgroundColor:'#c5d2df',show:false,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
    win.webContents.setUserAgent(win.webContents.getUserAgent()+' TicTacToeClient/1.1');
    win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',routing);win.webContents.on('will-redirect',routing);
    win.webContents.on('did-finish-load',cancelLoad);
    win.webContents.on('did-fail-load',(_e,code,_d,url,main)=>{if(main&&code!==-3&&url.startsWith('http')&&!url.startsWith(LOCAL))home(false,true).catch(()=>{});});
    win.webContents.on('render-process-gone',()=>{if(!quitting)home().catch(()=>{});});
    Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Игра',submenu:[{label:'Мой профиль (сеть)',click:online},{label:'Локальный профиль',click:()=>home()},{label:'Настройки сервера',click:()=>home(true)},{type:'separator'},{role:'quit',label:'Выход'}]},{label:'Вид',submenu:[{role:'togglefullscreen',label:'Полный экран'},{role:'reload',label:'Обновить'}]}]));
    win.once('ready-to-show',()=>win.show());
    // Show the local profile promptly, then try the shared server if set.
    await home();if(local.serverUrl)await online();
  }catch(e){dialog.showErrorBox('Ошибка запуска',e.message);app.quit();}
});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',e=>{quitting=true;if(!local||closed)return;e.preventDefault();local.close().finally(()=>{closed=true;app.quit();});});
