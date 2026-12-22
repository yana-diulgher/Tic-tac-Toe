'use strict';
const $=id=>document.getElementById(id);
let cfg={serverUrl:'',allowTest:false},target='/profile';
const api=async(data)=>{
  const r=await fetch('/native/config',data===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const j=await r.json();if(!r.ok)throw Error(j.error);return j;
};
function settings(next='/profile'){
  target=next;$('serverAddress').value=cfg.serverUrl;$('testNote').hidden=!cfg.allowTest;$('serverError').textContent='';
  if(!$('serverDialog').open)$('serverDialog').showModal();
}
async function connect(next='/profile'){
  if(!cfg.serverUrl){settings(next);return;}
  location.assign(cfg.serverUrl+next);
}
$('noticeOpen').onclick=()=>settings();$('logout').onclick=()=>connect();
document.querySelectorAll('a[href^="/connect"]').forEach(a=>a.onclick=e=>{e.preventDefault();const tab=new URL(a.href).searchParams.get('tab');connect(tab?'/online?tab='+encodeURIComponent(tab):'/profile');});
$('connectServer').onclick=async()=>{
  $('connectServer').disabled=true;
  try{cfg=await api({serverUrl:$('serverAddress').value.trim()});if(!cfg.serverUrl)throw Error('Укажи адрес сервера');$('serverDialog').close();await connect(target);}catch(e){$('serverError').textContent=e.message;}finally{$('connectServer').disabled=false;}
};
$('forgetServer').onclick=async()=>{try{cfg=await api({serverUrl:''});$('serverAddress').value='';$('serverDialog').close();}catch(e){$('serverError').textContent=e.message;}};
api().then(v=>{cfg=v;if(new URLSearchParams(location.search).has('connect'))settings();}).catch(()=>{$('status').textContent='Настройки подключения недоступны';});

if(new URLSearchParams(location.search).has('unavailable'))$('status').textContent='Общий сервер недоступен. Офлайн и LAN работают.';
