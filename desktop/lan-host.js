'use strict';
const net = require('node:net');
const os = require('node:os');
const crypto = require('node:crypto');
const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const LAN_IDLE_MS = 20000;
const token = () => crypto.randomBytes(16).toString('hex');
const secret = () => crypto.randomBytes(5).toString('hex').toUpperCase();
function privateIP(ip) {
  if (net.isIP(ip) !== 4) return false;
  const [a,b] = ip.split('.').map(Number);
  return a===10 || (a===172&&b>=16&&b<=31) || (a===192&&b===168) || (a===169&&b===254);
}
function addresses() {
  try{return [...new Set(Object.values(os.networkInterfaces()).flat().filter(a=>a && !a.internal && privateIP(a.address)).map(a=>a.address))];}catch{return [];}
}
function parseCode(code) {
  const m = String(code||'').trim().match(/^([\d.]+):(\d{1,5})\/([A-Fa-f0-9]{10})$/);
  if (!m || !privateIP(m[1]) || +m[2]<1024 || +m[2]>65535) throw Error('Введите полный код комнаты — адрес, порт и код после /');
  return {ip:m[1],port:+m[2],secret:m[3].toUpperCase()};
}
class Room {
  constructor(now=Date.now){this.now=now;this.secret=secret();this.x=token();this.o=null;this.board=Array(9).fill('');this.turn='X';this.winner=null;this.score={X:0,O:0,draw:0};this.lastX=now();this.lastO=0;this.closed=false;this.reason='';}
  close(reason='leave'){this.closed=true;this.reason=reason;}
  check(){const now=this.now();if(!this.closed&&(now-this.lastX>=LAN_IDLE_MS||(this.o&&now-this.lastO>=LAN_IDLE_MS)))this.close('timeout');}
  apply(q) {
    if (!q || q.secret!==this.secret || typeof q.token!=='string' || !/^[a-f0-9]{32}$/.test(q.token)) throw Error('Комната или код недействительны');
    this.check();
    if(this.closed){if(q.token===this.x||q.token===this.o)return {closed:true,reason:this.reason,ready:false};throw Error('Комната закрыта');}
    if(q.action==='join' && !this.o && q.token!==this.x){this.o=q.token;this.lastO=this.now();}
    const mark=q.token===this.x?'X':q.token===this.o?'O':null;
    if(!mark)throw Error('Комната занята или закрыта');
    if(mark==='X')this.lastX=this.now();else this.lastO=this.now();
    if(q.action==='move'){
      const i=q.index;
      if(!Number.isInteger(i)||i<0||i>8||!this.o||this.winner||this.turn!==mark||this.board[i])throw Error('Недопустимый ход');
      this.board[i]=mark;
      this.winner=lines.some(l=>l.every(n=>this.board[n]===mark))?mark:this.board.every(Boolean)?'draw':null;
      if(this.winner)this.score[this.winner]++;else this.turn=mark==='X'?'O':'X';
    } else if(q.action==='reset'){
      if(!this.winner)throw Error('Сначала завершите партию');
      this.board.fill('');this.turn='X';this.winner=null;
    } else if(q.action==='leave'){
      this.close();return {closed:true,reason:this.reason,ready:false};
    } else if(!['join','state'].includes(q.action)) throw Error('Неизвестное действие');
    return {board:[...this.board],turn:this.turn,winner:this.winner,ready:!!this.o,mark,score:{...this.score}};
  }
}
function requestPeer(peer,q){return new Promise((resolve,reject)=>{
  const sock=net.createConnection({host:peer.ip,port:peer.port});let buf='';
  const network=(message)=>Object.assign(Error(message),{code:'LAN_NETWORK'});
  const done=(e,v)=>{sock.destroy();e?reject(e):resolve(v);};
  sock.setTimeout(3500,()=>done(network('Хост не отвечает. Проверь Wi-Fi и открыта ли игра.')));
  sock.on('connect',()=>sock.write(JSON.stringify(q)+'\n'));
  sock.on('error',()=>done(network('Нет связи с хостом LAN')));
  sock.on('data',chunk=>{buf+=chunk.toString('utf8');if(buf.length>8192)return done(Error('Некорректный ответ хоста'));const n=buf.indexOf('\n');if(n<0)return;try{const r=JSON.parse(buf.slice(0,n));done(r.error?Error(r.error):null,r);}catch{done(Error('Некорректный ответ хоста'));}});
  sock.on('end',()=>done(network('Соединение закрыто')));
});}
class LanClient {
  constructor(){this.server=null;this.room=null;this.peer=null;this.guestToken=null;this.sockets=new Set();this.codes=[];this.lastPeer=0;this.retired=new Set();}
  async leave(linger=false){
    if(this.peer){try{await requestPeer(this.peer,{action:'leave',secret:this.peer.secret,token:this.guestToken});}catch{}}
    if(this.room&&!this.room.closed)this.room.close();
    const old=this.server, sockets=this.sockets;
    this.peer=null;this.guestToken=null;this.room=null;this.codes=[];this.lastPeer=0;this.server=null;this.sockets=new Set();
    if(old){
      let stopped=false;const stop=()=>{if(stopped)return;stopped=true;for(const s of sockets)s.destroy();sockets.clear();old.close();this.retired.delete(stop);};
      if(linger){this.retired.add(stop);setTimeout(stop,5000).unref();}else stop();
    }
    return {left:true};
  }
  async close(){await this.leave();for(const stop of this.retired)stop();}
  async finished(v){this.peer=null;await this.leave(true);return v;}
  async action(q){
    if(q.action==='leave')return this.leave(true);
    if(q.action==='host'){
      await this.leave();const ips=addresses();if(!ips.length)throw Error('Подключись к локальной сети Wi-Fi или Ethernet');
      const room=this.room=new Room(), sockets=this.sockets;const server=this.server=net.createServer(s=>{
        if(!privateIP(s.remoteAddress?.replace(/^::ffff:/,''))||sockets.size>=16){s.destroy();return;}
        sockets.add(s);s.on('close',()=>sockets.delete(s));s.on('error',()=>{});s.setTimeout(4000,()=>s.destroy());let buf='';
        s.on('data',chunk=>{buf+=chunk.toString('utf8');if(buf.length>4096){s.destroy();return;}const n=buf.indexOf('\n');if(n<0)return;let out;try{out=room.apply(JSON.parse(buf.slice(0,n)));}catch(e){out={error:e.message};}s.end(JSON.stringify(out)+'\n');});
      });
      try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'0.0.0.0',resolve);});}catch(e){this.server=null;this.room=null;throw e;}
      this.codes=ips.map(ip=>`${ip}:${server.address().port}/${this.room.secret}`);return this.state();
    }
    if(q.action==='join'){
      const peer=parseCode(q.code);await this.leave();const id=token();const result=await requestPeer(peer,{secret:peer.secret,token:id,action:'join'});if(result.closed)throw Error('Комната закрыта');this.peer=peer;this.guestToken=id;this.lastPeer=Date.now();this.codes=[q.code.trim()];return {...result,codes:this.codes};
    }
    if(!['state','move','reset'].includes(q.action))throw Error('Неизвестное действие');
    if(this.room){const v=this.room.apply({...q,secret:this.room.secret,token:this.room.x});return v.closed?this.finished(v):{...v,codes:this.codes};}
    if(this.peer){
      try{const v=await requestPeer(this.peer,{...q,secret:this.peer.secret,token:this.guestToken});this.lastPeer=Date.now();return v.closed?this.finished(v):{...v,codes:this.codes};}
      catch(e){if(e.message==='Комната закрыта'||(e.code==='LAN_NETWORK'&&Date.now()-this.lastPeer>=LAN_IDLE_MS)){this.peer=null;return this.finished({closed:true,reason:'timeout'});}throw e;}
    }
    return {idle:true};
  }
  state(){return this.action({action:'state'});}
}
module.exports={Room,LanClient,parseCode,privateIP,requestPeer,addresses,LAN_IDLE_MS};
