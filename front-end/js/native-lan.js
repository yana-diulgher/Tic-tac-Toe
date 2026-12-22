'use strict';
const $=id=>document.getElementById(id),cells=[...document.querySelectorAll('.btn')];
const lines=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const status=document.querySelector('.winner-text');let room=null,busy=false,joined=false,codeIndex=0;
document.querySelector('.text-for-X').hidden=true;document.querySelector('.text-for-O').hidden=true;
function render(){
 const winner=room?.winner,winning=lines.filter(l=>['X','O'].includes(winner)&&l.every(i=>room.board[i]===winner)).flat();
 cells.forEach((c,i)=>{const v=room?.board[i]||'';c.textContent=v;c.classList.toggle('mark-x',v==='X');c.classList.toggle('mark-o',v==='O');c.classList.toggle('winning-cell',winning.includes(i));c.classList.toggle('draw-cell',winner==='draw');c.disabled=!room?.ready||!!winner||room.turn!==room.mark||!!v;});
 $('reset').disabled=!winner;$('lanControls').hidden=!!room;$('roomInfo').hidden=!room;
 status.classList.toggle('match-finished',!!winner);
 if(!room){status.textContent='Создай комнату или введи полный код';$('scorePlayer1').textContent=$('scorePlayer2').textContent=$('drawPlayers').textContent='0';return;}
 $('nextAddress').hidden=!(room.codes?.length>1);
 $('roomCode').textContent=room.codes?.[codeIndex]||room.codes?.[0]||'';
 status.textContent=`Ты ${room.mark} · ${!room.ready?'Ожидание игрока':winner?winner==='draw'?'Ничья!':winner===room.mark?'Ты победил!':'Ты проиграл!':room.turn===room.mark?'Твой ход':'Ход соперника'}`;
 $('scorePlayer1').textContent=room.score.X;$('scorePlayer2').textContent=room.score.O;$('drawPlayers').textContent=room.score.draw;
}
async function call(action,data={}){
 if(busy)return;busy=true;
 try{
  const r=await fetch('/native/lan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...data}),signal:AbortSignal.timeout(6500)});
  const v=await r.json();if(!r.ok)throw Error(v.error||'Ошибка сети');
  if(v.left||v.idle){room=null;joined=false;codeIndex=0;}else{room=v;joined=true;}
  if(action==='host'||action==='join')document.querySelectorAll('dialog[open]').forEach(d=>d.close());
  render();
 }catch(e){status.textContent=e.message;const err=document.querySelector('dialog[open] .dialog-error');if(err)err.textContent=e.message;}
 finally{busy=false;}
}
$('create').onclick=()=>call('host');$('join').onclick=()=>call('join',{code:$('code').value.trim()});
$('leaveRoom').onclick=()=>call('leave');$('reset').onclick=()=>call('reset');
cells.forEach((c,i)=>c.onclick=()=>call('move',{index:i}));
$('copyCode').onclick=async()=>{const code=$('roomCode').textContent;try{await navigator.clipboard.writeText(code);$('copyCode').textContent='Скопировано';}catch{const range=document.createRange();range.selectNodeContents($('roomCode'));getSelection().removeAllRanges();getSelection().addRange(range);try{$('copyCode').textContent=document.execCommand('copy')?'Скопировано':'Выделено';}catch{$('copyCode').textContent='Выделено';}}};
// On devices with several adapters, tapping the code cycles through addresses.
$('nextAddress').onclick=()=>{if(room?.codes?.length>1){codeIndex=(codeIndex+1)%room.codes.length;render();$('copyCode').textContent='Копировать';}};
render();call('state');setInterval(()=>{if(joined)call('state');},700);
