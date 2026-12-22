const winLines = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
const $ = (id) => document.getElementById(id),
  cells = [...document.querySelectorAll(".btn")];
let room = null,
  busy = false,
  pendingRefresh = false, pendingLeave = false;
const status = document.querySelector(".winner-text");
document.querySelector(".text-for-X").style.display = "none";
document.querySelector(".text-for-O").style.display = "none";
$("back").style.display = "none";
function render() {
  const winner = room?.winner;
  const winning = winLines
    .filter(
      (l) =>
        ["X", "O"].includes(winner) && l.every((i) => room.board[i] === winner),
    )
    .flat();
  status.classList.toggle("match-finished", !!winner);
  cells.forEach((c, i) => {
    const v = room?.board[i] || "";
    c.textContent = v;
    c.classList.toggle("mark-x", v === "X");
    c.classList.toggle("mark-o", v === "O");
    c.classList.toggle("winning-cell", winning.includes(i));
    c.classList.toggle("draw-cell", winner === "draw");
    c.disabled =
      !room?.ready || !!room.winner || room.turn !== room.mark || !!v;
  });
  $("reset").disabled = !room?.winner;
  if (!room) {
    status.textContent = "Создай комнату или введи код";
    return;
  }
  status.textContent = `${room.code} · Ты ${room.mark} · ${!room.ready ? "Ожидание игрока" : room.winner ? (room.winner === "draw" ? "Ничья!" : room.winner === room.mark ? "Ты победил!" : "Ты проиграл!") : room.turn === room.mark ? "Твой ход" : "Ход соперника"}`;
  $("scorePlayer1").textContent = room.score.X;
  $("scorePlayer2").textContent = room.score.O;
  $("drawPlayers").textContent = room.score.draw;
}
async function call(url, data) {
  if (busy) { if(data?.action==="leave") pendingLeave=true; return; }
  busy = true;
  try {
    const r = await fetch(
      url,
      data
        ? {
            method: "POST",
            signal: AbortSignal.timeout(8000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          }
        : { cache: "no-store", signal: AbortSignal.timeout(8000) },
    );
    const v = await r.json();
    if (!r.ok) {
      if ((room || !data) && [403,404].includes(r.status)) return closeView("Соперник вышел или потерял подключение. Комната закрыта.");
      throw Error(v.error || "Не удалось подключиться");
    }
    if(v.left)return closeView("Ты вышел из комнаты.");
    const firstRoom = !room;
    room = v;
    const urlWithRoom = new URL(location.href);
    urlWithRoom.searchParams.set("room", room.code);
    history.replaceState(null, "", urlWithRoom);
    // The LAN session cookie is issued by create/join; connect only afterwards.
    if (firstRoom) window.tttRealtime?.start();
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    $("lanControls").hidden = true;
    $("roomInfo").hidden = false;
    $("roomCode").textContent = room.code;
    render();
  } catch (e) {
    if(room)cells.forEach(c=>c.disabled=true);
    status.textContent = e.message;
    const err = document.querySelector("dialog[open] .dialog-error");
    if (err) err.textContent = e.message;
  } finally {
    busy = false;
    if(pendingLeave){pendingLeave=false;if(room)queueMicrotask(()=>call("/api/lan/"+room.code,{action:"leave"}));}
    else if (pendingRefresh) {
      pendingRefresh = false;
      queueMicrotask(refreshRoom);
    }
  }
}
function closeView(message){
  room=null;
  const cleanUrl=new URL(location.href);cleanUrl.searchParams.delete("room");history.replaceState(null,"",cleanUrl);
  $("lanControls").hidden=false;$("roomInfo").hidden=true;
  $("scorePlayer1").textContent=$("scorePlayer2").textContent=$("drawPlayers").textContent="0";
  render();status.textContent=message;
}
$("leaveRoom").onclick=()=>room&&call("/api/lan/"+room.code,{action:"leave"});
document.querySelectorAll('a[href="/profile"],a[href="/"]').forEach(a=>a.addEventListener("click",async e=>{
  if(!room)return;e.preventDefault();
  try{await fetch("/api/lan/"+room.code,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"leave"}),signal:AbortSignal.timeout(5000)});}catch{}
  location.assign("/profile");
}));
$("create").onclick = () => call("/api/lan", {});
$("join").onclick = () => {
  const code = $("code").value.trim().toUpperCase();
  if (/^[A-F0-9]{6}$/.test(code)) call("/api/lan/" + code, { action: "join" });
  else
    document.querySelector("#lan-join .dialog-error").textContent =
      "Введите 6 символов кода (0–9, A–F)";
};
cells.forEach(
  (c, i) =>
    (c.onclick = () =>
      room && call("/api/lan/" + room.code, { action: "move", index: i })),
);
$("reset").onclick = () =>
  room && call("/api/lan/" + room.code, { action: "reset" });
function refreshRoom() {
  if (!room) return;
  if (busy) { pendingRefresh = true; return; }
  call("/api/lan/" + room.code);
}
window.addEventListener("ttt:refresh", refreshRoom);
setInterval(() => { if (!window.tttRealtime?.connected) refreshRoom(); }, 700);
setInterval(() => { if (window.tttRealtime?.connected) refreshRoom(); }, 10000);
render();
const previousRoom = new URLSearchParams(location.search).get("room");
if (previousRoom && /^[A-F0-9]{6}$/i.test(previousRoom))
  call("/api/lan/" + previousRoom.toUpperCase());

$("copyCode").onclick = async () => {
  try {
    await navigator.clipboard.writeText(room.code);
    $("copyCode").textContent = "Скопировано";
  } catch {
    const r = document.createRange();
    r.selectNodeContents($("roomCode"));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    $("copyCode").textContent = "Выделено";
  }
};
