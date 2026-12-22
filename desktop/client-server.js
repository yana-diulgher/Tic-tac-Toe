'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {LanClient,privateIP}=require('./lan-host');
const LOCAL='http://127.0.0.1:43808';
function validateURL(raw,allowTest=false){
  if(typeof raw!=='string')throw Error('Укажи адрес сервера');
  if(!raw.trim())return '';
  let u;try{u=new URL(raw.trim());}catch{throw Error('Введи полный адрес, начиная с https://');}
  if(u.username||u.password||u.pathname!=='/'||u.search||u.hash||!u.hostname||u.hostname==='appassets.androidplatform.net')throw Error('Нужен только адрес сервера без пути, логина или пароля');
  if(u.origin===LOCAL)throw Error('Это адрес самого приложения');
  if(u.protocol==='https:')return u.origin;
  if(allowTest&&u.protocol==='http:'&&(privateIP(u.hostname)||u.hostname==='127.0.0.1'))return u.origin;
  throw Error('Для общего сервера нужен HTTPS. HTTP доступен только в тестовой сборке для частных IP.');
}
// Check only the bundled, validated server with no cookies, redirects or secrets.
async function checkSharedServer(serverUrl){
  if(!serverUrl)return false;
  try{
    const r=await fetch(serverUrl+'/api/health',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6500)});
    if(!r.ok)return false;
    if(!String(r.headers.get('content-type')).includes('application/json'))return false;
    const health=await r.json();return health.app==='Tic-Tac-Toe'&&health.ready!==false;
  }catch{return false;}
}
function setup({front,defaultURL='',allowTest=false}){
  const lan=new LanClient();let serverUrl='';let sequence=Promise.resolve(),checking=null;
  try{serverUrl=validateURL(defaultURL,allowTest);}catch{}
  // Previously saved server.json is deliberately ignored. All users connect
  // to the same address included in release-config.json.
  function status(){
    if(!checking)checking=checkSharedServer(serverUrl).finally(()=>{checking=null;});
    return checking;
  }
  const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.png':'image/png','.json':'application/json; charset=utf-8'};
  const server=http.createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Frame-Options','DENY');res.setHeader('X-Content-Type-Options','nosniff');
    const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
    if(req.headers.host!=='127.0.0.1:43808')return json(403,{error:'Недопустимый адрес'});
    let u;try{u=new URL(req.url,LOCAL);}catch{return json(400,{error:'Неверный адрес'});}
    if(u.origin!==LOCAL)return json(403,{error:'Недопустимый адрес'});
    if(req.method==='GET'&&u.pathname==='/native/status'){status().then(online=>json(200,{online,serverUrl}));return;}
    if(req.method==='GET'&&u.pathname==='/native/config')return json(200,{serverUrl,allowTest});
    if(req.method==='POST'&&u.pathname==='/native/lan'){
      if(req.headers.origin!==LOCAL||!String(req.headers['content-type']).startsWith('application/json'))return json(403,{error:'Недопустимый источник'});
      let raw='';req.on('data',chunk=>{raw+=chunk.toString();if(raw.length>4096)req.destroy();});
      req.on('end',()=>{let q;try{q=JSON.parse(raw);if(!q||typeof q!=='object'||Array.isArray(q))throw Error();}catch{return json(400,{error:'Некорректные данные'});}
        const pending=sequence.then(()=>lan.action(q));sequence=pending.catch(()=>{});pending.then(v=>json(200,v),e=>json(400,{error:e.message}));
      });return;
    }
    if(req.method!=='GET')return json(405,{error:'Недоступно'});
    const mapped={'/':'html/profile.html','/profile':'html/profile.html','/game':'html/index.html','/lan':'html/native-lan.html'}[u.pathname];
    const rel=mapped||(/^\/(?:css|js)\/[a-zA-Z0-9_-]+\.(?:css|js)$/.test(u.pathname)||/^\/icon-(?:192|512)\.png$/.test(u.pathname)||u.pathname==='/manifest.json'?u.pathname.slice(1):null);
    if(!rel)return json(404,{error:'Недоступно'});
    fs.readFile(path.join(front,rel),(e,buf)=>{if(e)return json(404,{error:'Файл не найден'});res.writeHead(200,{'Content-Type':types[path.extname(rel)]||'application/octet-stream'});res.end(buf);});
  });
  return {server,lan,get serverUrl(){return serverUrl;},start:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(43808,'127.0.0.1',resolve);}),close:async()=>{await lan.close();server.close();}};
}
module.exports={setup,validateURL,checkSharedServer,LOCAL};
