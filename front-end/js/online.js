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
const $ = (id) => document.getElementById(id);
let tab = "lobbies",
  code = "",
  peer = 0,
  uid = 0,
  busy = false,
  pending = false,
  leavingForProfile = false;
async function api(a, d = {}, post = false) {
  const r = await fetch(
    "/api/social/" + a + (post ? "" : "?" + new URLSearchParams(d)),
    post
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(d),
          signal: AbortSignal.timeout(8000)
        }
      : {cache: "no-store", signal: AbortSignal.timeout(8000)},
  );
  if (r.status === 401) {
    location.href = "/login";
    throw Error("Войдите в аккаунт");
  }
  let j;
  try { j = await r.json(); } catch { throw Error("Игровой сервер недоступен. Попробуй позже."); }
  if (!r.ok) throw Error(j.error || "Ошибка");
  return j;
}
function run(fn) {
  return async () => {
    const originalCode = code;
    try {
      $("status").textContent = "";
      await fn();
    } catch (e) {
      if (originalCode && originalCode !== code) return;
      if (originalCode && ["Комната закрыта", "Комната не найдена"].includes(e.message)) {
        returnLobby("Комната закрыта. Ты вернулся в лобби.");
        return;
      }
      $("status").textContent = e.message;
      const err = document.querySelector("dialog[open] .dialog-error");
      if (err) err.textContent = e.message;
      else if ($("personDialog").open) $("personError").textContent = e.message;
      else if ($("chatDialog").open) $("chatError").textContent = e.message;
    }
  };
}
function entry(parent, text, buttons = [], options = {}) {
  const row = document.createElement("div");
  row.className = "entry";
  if (options.contact) {
    const av = document.createElement("div");
    av.className = "dm-avatar contact-avatar";
    avatar(av, options.contact.image);
    row.append(av);
  }
  const s = document.createElement("span");
  if (options.leader) {
    // Only the nickname is red; rank and score keep their usual appearance.
    row.classList.toggle("top-leader", true);
    const prefix = document.createElement("span");
    prefix.textContent = options.leader.rank + ". ";
    const nick = document.createElement("span");
    nick.className = "leader-nick";
    nick.textContent = options.leader.username;
    const suffix = document.createElement("span");
    suffix.textContent = " — " + options.leader.score;
    s.append(prefix, nick, suffix);
  } else s.textContent = text;
  row.append(s);
  for (const [label, fn] of buttons) {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = run(fn);
    row.append(b);
  }
  parent.append(row);
}
function matchEntry(parent, match) {
  const ownRole = match.x === uid ? "X" : "O";
  const opponentRole = ownRole === "X" ? "O" : "X";
  const ownName = ownRole === "X" ? match.player_x : match.player_o;
  const opponentName = ownRole === "X" ? match.player_o : match.player_x;
  const draw = match.result === "draw";
  const result = draw ? "draw" : match.result === ownRole ? "win" : "loss";
  const row = document.createElement("div");
  row.className = "entry match-record";
  row.classList.toggle("match-win", result === "win");
  row.classList.toggle("match-loss", result === "loss");
  row.classList.toggle("match-draw", draw);
  row.setAttribute("aria-label", draw ? "Ничья" : result === "win" ? "Победа" : "Поражение");

  const points = document.createElement("strong");
  points.className = "match-points";
  const delta = match.rating_delta;
  // Use persisted match-specific points, including zero for an unranked match.
  // A missing old rating record is displayed as unknown, not fabricated.
  points.textContent = Number.isInteger(delta) ? (delta > 0 ? "+" : "") + delta : "—";
  points.classList.toggle("points-positive", Number.isInteger(delta) && delta > 0);
  points.classList.toggle("points-negative", Number.isInteger(delta) && delta < 0);
  points.title = Number.isInteger(delta)
    ? (match.ranked ? "Изменение рейтинга" : "Нерейтинговый матч")
    : "Нет записи об изменении рейтинга";
  const players = document.createElement("div");
  players.className = "match-players";
  function player(role, name) {
    const el = document.createElement("div");
    el.className = "match-player";
    const symbol = document.createElement("strong");
    symbol.className = "match-role";
    symbol.textContent = role;
    const nick = document.createElement("span");
    nick.className = "match-nick";
    nick.textContent = name;
    nick.title = name;
    el.append(symbol, nick);
    return el;
  }
  const versus = document.createElement("strong");
  versus.className = "match-versus";
  versus.textContent = "VS";
  players.append(player(ownRole, ownName), versus, player(opponentRole, opponentName));

  const time = document.createElement("time");
  time.className = "match-date";
  const date = new Date(match.created.replace(" ", "T") + "Z");
  if (Number.isNaN(date.getTime())) time.textContent = match.created;
  else {
    time.dateTime = date.toISOString();
    time.textContent = date.toLocaleString("ru-RU", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  }
  // Keep the complete match readable to assistive technologies and via
  // a hover tooltip even when a very narrow device truncates long names.
  const outcome = draw ? "Ничья" : result === "win" ? "Победа" : "Поражение";
  const full = `${outcome}: ${points.textContent}, ${ownRole} ${ownName} VS ${opponentRole} ${opponentName}, ${time.textContent}`;
  row.title = full;
  row.setAttribute("aria-label", full);
  row.append(points, players, time);
  parent.append(row);
}
function renderPlayers(j) {
  const r = j.room;
  const own = j.mark;
  const opponent = own === "X" ? "O" : "X";
  const names = new Map((j.names || []).map(n => [n.id, n.username]));
  function player(prefix, mark) {
    const id = mark === "X" ? r.host : r.guest;
    const name = id ? (names.get(id) || "???") : "???";
    const role = $(prefix + "Role");
    role.textContent = mark;
    role.dataset.mark = mark;
    const nickname = $(prefix + "Name");
    nickname.textContent = name;
    nickname.title = name;
    const lamp = $(prefix + "ReadyLamp");
    const ready = !!id && !!r["ready_" + mark.toLowerCase()] && !r.closed;
    lamp.classList.toggle("ready", ready);
    lamp.classList.toggle("absent", !id);
    const label = !id ? "Нет соперника" : ready ? "Готов" : "Не готов";
    lamp.setAttribute("aria-label", label);
    lamp.title = label;
  }
  player("my", own);
  player("op", opponent);
  $("myScoreLabel").textContent = own + " · Ты";
  $("opScoreLabel").textContent = opponent + " · Соперник";
  $("myScore").textContent = String(j.score?.[own] ?? 0);
  $("opScore").textContent = String(j.score?.[opponent] ?? 0);
  $("drawScore").textContent = String(j.score?.draw ?? 0);
}
function show(t) {
  if (t === "lobbies" && code) t = "room";
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  tab = t;
  const url = new URL(location.href);
  url.searchParams.set("tab", t === "room" ? "lobbies" : t);
  if (code) url.searchParams.set("room", code);
  else url.searchParams.delete("room");
  history.replaceState(null, "", url);
  for (const k of ["lobbies", "room", "friends", "chat", "rating", "history"])
    $(k).hidden = k !== t;
  refresh().catch((e) => ($("status").textContent = e.message));
}
function roomClosureMessage(state) {
  if (state.close_reason === "duplicate") return "Комната закрыта: у игрока уже есть другая активная комната.";
  if (state.closed_by === uid) {
    return state.close_reason === "timeout"
      ? "Соединение с комнатой потеряно. Комната закрыта."
      : "Ты вышел из комнаты.";
  }
  if (state.closed_by) {
    return state.close_reason === "timeout"
      ? "Соперник потерял подключение. Комната закрыта."
      : "Соперник вышел из комнаты. Игра завершена.";
  }
  return "Комната закрыта. Ты вернулся в лобби.";
}
function returnLobby(message) {
  code = "";
  $("code").value = "";
  $("roomtext").value = "";
  $("roomchat").replaceChildren();
  $("board").replaceChildren();
  show("lobbies");
  $("status").textContent = message || "";
}
async function join(c) {
  c = c.trim().toUpperCase();
  if (!/^[A-F0-9]{8}$/.test(c)) throw Error("Введите 8 символов кода (0–9, A–F)");
  if (code && code !== c) throw Error("Сначала выйдите из текущей комнаты");
  await api("join", { code: c }, true);
  code = c;
  show("room");
}
async function messages(id, d) {
  const j = await api("messages", d);
  if (id === "roomchat" && (tab !== "room" || d.room !== code)) return;
  const el = $(id);
  const atBottom = !el.childNodes.length || el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  const top = el.scrollTop;
  el.replaceChildren();
  for (const m of j.messages.reverse()) entry(el, m.username + ": " + m.body);
  el.scrollTop = atBottom ? el.scrollHeight : top;
}
async function refresh() {
  if (busy) {
    pending = true;
    return;
  }
  busy = true;
  try {
    // Reconcile the room even if one of its players opens friends/chat/rating.
    // This GET also renews that player's room-specific presence lease.
    let roomState = null;
    if (code) {
      const requestedCode = code;
      try {
        roomState = await api("room", { code: requestedCode });
      } catch (e) {
        if (code !== requestedCode) return;
        if (["Комната закрыта", "Комната не найдена"].includes(e.message)) {
          returnLobby("Комната закрыта. Ты вернулся в лобби.");
          return;
        }
        throw e;
      }
      if (code !== requestedCode) return;
      if (roomState.room.closed) {
        returnLobby(roomClosureMessage(roomState));
        return;
      }
    }
    if (tab === "lobbies") {
      const j = await api("list");
      if (tab !== "lobbies") return;
      $("rooms").replaceChildren();
      if (!j.rooms.length)
        $("rooms").textContent = "Пока нет открытых комнат. Создай первую!";
      for (const r of j.rooms)
        entry(
          $("rooms"),
          r.username + " · " + r.code + (r.ranked ? " · рейтинг" : ""),
          [["Войти", () => join(r.code)]],
        );
      window.tttPaginate?.("rooms");
    } else if (tab === "room") {
      const j = roomState;
      if (!j) return;
      const r = j.room;
      $("roomtitle").textContent = "Комната " + code;
      renderPlayers(j);
      $("turn").textContent = r.closed
        ? "Комната закрыта"
        : r.result
          ? (r.result === "draw" ? "Ничья!" : r.result === j.mark ? "Ты победил!" : "Соперник победил")
          : !r.guest
            ? "Ожидаем соперника"
            : !r.started
              ? "Ожидаем готовности игроков"
              : r.turn === j.mark ? "Твой ход" : "Ход соперника";
      const ownReady = !!r["ready_" + j.mark.toLowerCase()];
      $("ready").textContent = ownReady ? "Ты готов" : "Готов";
      $("ready").disabled = !!(r.closed || r.started || !r.guest || ownReady);
      $("invite").disabled = !!(r.closed || r.guest);
      $("roomsend").disabled = !!r.closed;
      $("rematch").disabled = !r.result || !!r.closed;
      $("turn").classList.toggle("match-finished", !!r.result);
      const board = JSON.parse(r.board);
      const winning = winLines
        .filter(
          (l) =>
            ["X", "O"].includes(r.result) &&
            l.every((i) => board[i] === r.result),
        )
        .flat();
      $("board").replaceChildren();
      board.forEach((m, i) => {
        const b = document.createElement("button");
        b.textContent = m;
        b.setAttribute("aria-label", `Ячейка ${i + 1}: ${m || "свободна"}`);
        b.className = m.toLowerCase();
        b.classList.toggle("winning-cell", winning.includes(i));
        b.classList.toggle("draw-cell", r.result === "draw");
        b.disabled = !!(
          m ||
          r.result ||
          !r.started ||
          r.turn !== j.mark ||
          r.closed
        );
        b.onclick = run(async () => {
          await api("move", { code, index: i }, true);
          await refresh();
        });
        $("board").append(b);
      });
      await messages("roomchat", { room: code });
    } else if (tab === "friends") {
      const j = await api("friends");
      if (tab !== "friends") return;
      $("friendlist").replaceChildren();
      for (const f of j.friends) {
        const buttons = [
          ["Профиль", () => person(f.id)],
          ["Написать", () => openChat(f.id)]
        ];
        if (!f.accepted && f.a !== uid) buttons.push(["Принять", async () => {
          await api("accept", { user: f.id }, true);
          await refresh();
        }]);
        buttons.push([f.accepted ? "Удалить из друзей" : "Отменить заявку", async () => {
          await api("remove", { user: f.id }, true);
          await refresh();
        }]);
        entry($("friendlist"), f.username + " #" + f.id + (f.accepted ? "" : " · заявка"), buttons, {contact: f});
      }
      if (!j.friends.length) $("friendlist").textContent = "Пока нет друзей.";
      window.tttPaginate?.("friendlist");
    } else if (tab === "chat") {
      const { contacts } = await api("conversations");
      if (tab !== "chat") return;
      $("chatlist").replaceChildren();
      if (!contacts.length) $("chatlist").textContent = "Пока нет переписок.";
      for (const f of contacts) {
        entry($("chatlist"),
          f.username + " · " + (f.online ? "В сети" : "Не в сети") + (f.unread ? " · ✉ " + f.unread : ""),
          [["Написать", () => openChat(f.id)], ["Профиль", () => person(f.id)]],
          {contact: f});
      }
      window.tttPaginate?.("chatlist");
    } else if (tab === "rating") {
      const j = await api("rating", {
        period: $("period").value,
        friends: $("onlyfriends").checked ? "1" : "0",
      });
      if (tab !== "rating") return;
      $("leaders").replaceChildren();
      j.rating.forEach((r, i) =>
        entry($("leaders"), i + 1 + ". " + r.username + " — " + r.score, [],
          i < 3 ? {leader: {rank: i + 1, username: r.username, score: r.score}} : {}),
      );
      if (!j.rating.length) $("leaders").textContent = "Нет игроков.";
      window.tttPaginate?.("leaders");
    } else if (tab === "history") {
      const j = await api("history");
      if (tab !== "history") return;
      $("matches").replaceChildren();
      for (const r of j.history) matchEntry($("matches"), r);
      if (!j.history.length) $("matches").textContent = "Пока нет матчей.";
      window.tttPaginate?.("matches");
    }
  } finally {
    busy = false;
    if (pending) {
      pending = false;
      queueMicrotask(() =>
        refresh().catch((e) => ($("status").textContent = e.message)),
      );
    }
  }
}
$("create").onclick = run(async () => {
  if (code) throw Error("Сначала выйдите из текущей комнаты");
  const j = await api(
    "create",
    { private: $("private").checked, ranked: $("ranked").checked },
    true,
  );
  code = j.code;
  show("room");
});
$("join").onclick = run(() => join($("code").value.trim()));
for (const a of ["ready", "rematch"])
  $(a).onclick = run(async () => {
    await api(a, { code }, true);
    await refresh();
  });
$("leave").onclick = run(async () => {
  const departingCode = code;
  if (!departingCode) return;
  $("leave").disabled = true;
  try {
    await api("leave", { code: departingCode }, true);
    if (code === departingCode) returnLobby("Ты вышел из комнаты.");
  } finally { $("leave").disabled = false; }
});
// Profile navigation is an explicit exit too. Reloads/back/closing the app
// are handled by the server lease, so a quick reload doesn't kill a match.
document.querySelectorAll('a[href="/profile"]').forEach(a => a.addEventListener("click", async event => {
  if (!code) return;
  event.preventDefault();
  if (leavingForProfile) return;
  leavingForProfile = true;
  try { await api("leave", { code }, true); } catch {}
  returnLobby("");
  location.assign("/profile");
}));
window.addEventListener("pageshow", event => {
  if (event.persisted) { leavingForProfile = false; syncClub(); }
});
$("invite").onclick = run(async () => {
  const roomCode = code;
  const dialog = $("inviteDialog");
  $("inviteList").replaceChildren();
  dialog.querySelector(".dialog-error").textContent = "";
  dialog.showModal();
  const {friends} = await api("friends");
  if (code !== roomCode || !dialog.open) return;
  const accepted = friends.filter(f => f.accepted);
  if (!accepted.length) $("inviteList").textContent = "У тебя пока нет друзей.";
  for (const f of accepted) {
    entry($("inviteList"), f.username, [["Пригласить", async () => {
      if (code !== roomCode) throw Error("Комната изменилась");
      await api("invite", {code: roomCode, user: f.id}, true);
      dialog.close();
      $("status").textContent = "Приглашение отправлено";
    }]]);
  }
  window.tttPaginate?.("inviteList", true);
});
$("roomsend").onclick = run(async () => {
  await api("send", { room: code, body: $("roomtext").value }, true);
  $("roomtext").value = "";
  await refresh();
});
// Personal chat is independent of the selected club tab.
let chatContact = null, chatVersion = 0, chatRequest = null, chatOpening = 0;
let chatSignature = "", lastRead = 0, sending = false;
function avatar(el, image) {
  el.replaceChildren();
  el.classList.toggle("default-avatar", !image);
  if (image) {
    const img = document.createElement("img");
    img.src = image;
    img.alt = "Фото профиля";
    img.onerror = () => {
      if (img.parentNode !== el) return;
      img.remove();
      el.classList.toggle("default-avatar", true);
    };
    el.append(img);
  }
}
function setPresence(online) {
  const el = $("chatPresence");
  el.textContent = online ? "В сети" : "Не в сети";
  el.classList.toggle("is-online", !!online);
}
function avatarMenu(open) {
  $("chatAvatarMenu").hidden = !open;
  $("chatAvatar").setAttribute("aria-expanded", String(open));
}
$("chatAvatar").onclick = () => avatarMenu($("chatAvatarMenu").hidden);
$("viewChatAvatar").onclick = () => {
  avatarMenu(false);
  if (!chatContact) return;
  $("avatarPreviewName").textContent = chatContact.username;
  avatar($("avatarPreviewImage"), chatContact.image);
  if (!$("avatarPreview").open) $("avatarPreview").showModal();
};
$("viewChatProfile").onclick = run(async () => {
  const id = peer;
  avatarMenu(false);
  $("chatDialog").close();
  await person(id);
});
$("chatDialog").addEventListener("click", (e) => {
  if (!e.target.closest(".dm-avatar-wrap")) avatarMenu(false);
});
$("chatDialog").addEventListener("close", () => {
  if ($("chatDialog").open) return;
  chatVersion++;
  chatOpening++;
  chatRequest = null;
  avatarMenu(false);
  refresh().catch(() => {});
});

function sizeInput() {
  const el = $("text");
  el.style.height = "auto";
  const max = 122; // 5 lines × 20px + 20px padding + 2px border
  const h = el.scrollHeight + 2;
  el.style.height = Math.min(max, Math.max(42, h)) + "px";
  el.style.overflowY = h > max ? "auto" : "hidden";
}
$("text").addEventListener("input", sizeInput);
$("text").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    $("send").click();
  }
});

async function openChat(id) {
  const opening = ++chatOpening;
  const { profile: contact } = await api("profile", { user: id });
  if (opening !== chatOpening) return;
  if (contact.id === uid) return;
  if ($("personDialog").open) $("personDialog").close();
  if (peer !== contact.id) $("text").value = "";
  peer = contact.id;
  chatContact = contact;
  chatVersion++;
  chatRequest = null;
  chatSignature = "";
  lastRead = 0;
  $("chatname").textContent = contact.username;
  avatar($("chatAvatar"), contact.image);
  setPresence(contact.online);
  avatarMenu(false);
  $("chatError").textContent = "";
  $("chatmessages").replaceChildren();
  if (!$("chatDialog").open) $("chatDialog").showModal();
  sizeInput();
  $("text").focus();
  await refreshChat();
}
function renderMessages(items) {
  const el = $("chatmessages");
  const signature = items.map(m => m.id).join(",");
  if (signature === chatSignature && el.childNodes.length) return;
  const atBottom = !el.childNodes.length || el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  const scrollTop = el.scrollTop;
  chatSignature = signature;
  el.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "subtitle";
    empty.textContent = "Начни переписку.";
    el.append(empty);
  }
  for (const m of [...items].reverse()) {
    const row = document.createElement("div");
    row.className = "dm-row" + (m.sender === uid ? " outgoing" : "");
    const bubble = document.createElement("div");
    bubble.className = "dm-bubble";
    const body = document.createElement("span");
    body.textContent = m.body;
    const time = document.createElement("time");
    const date = new Date(m.created.replace(" ", "T") + "Z");
    time.textContent = isNaN(date) ? m.created : date.toLocaleTimeString("ru-RU", {hour: "2-digit", minute: "2-digit"});
    time.title = isNaN(date) ? m.created : date.toLocaleString("ru-RU");
    bubble.append(body, time);
    row.append(bubble);
    el.append(row);
  }
  if (atBottom) el.scrollTop = el.scrollHeight;
  else el.scrollTop = scrollTop;
}
async function refreshChat() {
  if (!peer || !$("chatDialog").open) return;
  const version = chatVersion, id = peer;
  if (chatRequest?.version === version) {
    chatRequest.pending = true;
    return chatRequest.promise;
  }
  const current = () => version === chatVersion && peer === id && $("chatDialog").open;
  const request = {version, promise: null, pending: false};
  chatRequest = request;
  request.promise = (async () => {
    try {
      const j = await api("messages", {user: id});
      if (!current()) return;
      setPresence(j.online);
      renderMessages(j.messages);
      // Only clear unread messages when this conversation has actually been rendered
      // in the focused window; messages arriving after the fetched batch stay unread.
      const through = Math.max(0, ...j.messages.filter(m => m.sender === id).map(m => m.id));
      if (through > lastRead && document.visibilityState === "visible" && document.hasFocus() && !$("avatarPreview").open) {
        await api("read", {user: id, through}, true);
        if (current()) lastRead = through;
      }
      if (current()) $("chatError").textContent = "";
    } catch (e) {
      if (current()) {
        $("chatError").textContent = e.message;
        // Network failure is not proof that the other player went offline.
        $("chatPresence").textContent = "Статус недоступен";
        $("chatPresence").classList.remove("is-online");
      }
    } finally {
      if (chatRequest === request) {
        chatRequest = null;
        if (request.pending && current()) queueMicrotask(refreshChat);
      }
    }
  })();
  return request.promise;
}
$("send").onclick = async () => {
  const id = peer, version = chatVersion, text = $("text").value;
  if (sending || !id || !text.trim()) return;
  sending = true;
  $("send").disabled = true;
  try {
    await api("send", {user: id, body: text}, true);
    if (version === chatVersion && peer === id) {
      // Preserve any text typed while the previous message was being sent.
      if ($("text").value === text) $("text").value = "";
      sizeInput();
      await refreshChat();
      if (version === chatVersion) $("chatmessages").scrollTop = $("chatmessages").scrollHeight;
    }
  } catch (e) {
    if (version === chatVersion) $("chatError").textContent = e.message;
  } finally {
    sending = false;
    $("send").disabled = false;
  }
};
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshChat(); });
window.addEventListener("focus", refreshChat);
$("avatarPreview").addEventListener("close", refreshChat);

let searchVersion = 0,
  searchTimer;
async function searchPeople() {
  const q = $("search").value.trim(),
    version = ++searchVersion;
  $("results").replaceChildren();
  $("resultsFrame").hidden = !q;
  $("friendlistFrame").hidden = !!q;
  if (!q) { await refresh(); return; }
  $("results").textContent = "Поиск…";
  const j = await api("users", { q: q.replace(/^#/, "") });
  if (version !== searchVersion) return;
  $("results").replaceChildren();
  if (!j.users.length) $("results").textContent = "Игроки не найдены";
  for (const u of j.users)
    entry($("results"), u.username + " #" + u.id, [
      ["◉ Профиль", () => person(u.id)],
      ["Написать", () => openChat(u.id)],
      [
        "＋ Друг",
        async () => {
          await api("friend", { user: u.id }, true);
          $("status").textContent = "Заявка отправлена или уже существует";
          await refresh();
        },
      ],
    ], {contact: u});
  window.tttPaginate?.("results", true);
}
async function person(id) {
  const j = await api("profile", { user: id }), p = j.profile, el = $("personContent");
  el.replaceChildren();
  $("personError").textContent = "";
  const av = document.createElement("div");
  av.className = "dm-avatar";
  avatar(av, p.image);
  el.append(av);
  const h = document.createElement("h2");
  h.textContent = p.username;
  el.append(h);
  const info = document.createElement("p");
  info.textContent = "ID #" + p.id + " · Рейтинг " + p.rating + " · С " + p.created_at.slice(0, 10);
  el.append(info);
  const presence = document.createElement("p");
  presence.textContent = p.online ? "В сети" : "Не в сети";
  el.append(presence);
  const buttons = [];
  const update = (action) => async () => {
    await api(action, {user: id}, true);
    await person(id);
    await refresh();
  };
  if (j.relationship === "none") buttons.push(["Добавить в друзья", update("friend")]);
  if (j.relationship === "incoming") buttons.push(["Принять заявку", update("accept")], ["Отклонить", update("reject")]);
  if (j.relationship === "outgoing") buttons.push(["Отменить заявку", update("remove")]);
  if (j.relationship === "friends") buttons.push(["Удалить из друзей", update("remove")]);
  if (j.relationship !== "self") buttons.push(["Написать", () => openChat(id)]);
  entry(el, ({outgoing: "Заявка отправлена", friends: "Вы друзья", incoming: "Входящая заявка", self: "Ваш профиль"})[j.relationship] || "Профиль игрока", buttons);
  if (!$("personDialog").open) $("personDialog").showModal();
}
$("copyroom").onclick = run(async () => {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(code);
    $("status").textContent = "Код скопирован: " + code;
  } else {
    window.prompt("Скопируй код комнаты:", code);
  }
});
$("find").onclick = run(searchPeople);
$("search").oninput = () => {
  searchVersion++;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(run(searchPeople), 250);
};
$("search").onkeydown = (e) => {
  if (e.key === "Enter") {
    clearTimeout(searchTimer);
    run(searchPeople)();
  }
};
$("period").onchange = $("onlyfriends").onchange = run(refresh);
fetch("/api/me", {cache:"no-store", signal:AbortSignal.timeout(8000)})
  .then(async (r) => {
    if (r.status===401) {location.href="/login";throw Error("Войдите в аккаунт");}
    if (!r.ok) throw Error("Игровой сервер недоступен");
    const j = await r.json();
    uid = j.profile.id;
    const params = new URLSearchParams(location.search);
    const requested = (params.get("room") || "").toUpperCase();
    let selected = ["friends", "chat", "rating", "history"].includes(params.get("tab"))
      ? params.get("tab") : "lobbies";
    if (requested) {
      try {
        // A notification has already joined the room; a reload must not join twice.
        const state = await api("room", {code: requested});
        if (state.room.closed) {
          selected = "lobbies";
          $("status").textContent = roomClosureMessage(state);
        } else code = requested;
      } catch (e) {
        $("status").textContent = e.message;
      }
    }
    if (!requested && !code && selected === "lobbies") {
      try {
        const active = await api("active_room");
        if (active.code) code = active.code;
      } catch (e) { $("status").textContent = e.message; }
    }
    window.tttRealtime?.start();
    show(selected);
  })
  .catch(e => { $("status").textContent=e.message; if(navigator.userAgent?.includes("TicTacToeClient")) location.href="http://127.0.0.1:43808/profile?unavailable=1"; });
function syncClub() {
  if (!uid) return;
  refresh().catch((e) => ($("status").textContent = e.message));
  refreshChat();
}
window.addEventListener("ttt:refresh", syncClub);
// Fast HTTP fallback when WebSocket is unavailable. Periodic reconciliation
// also refreshes presence expiration and repairs missed events after reconnect.
setInterval(() => { if (!window.tttRealtime?.connected) syncClub(); }, 1500);
setInterval(() => { if (window.tttRealtime?.connected && code) syncClub(); }, 5000);
setInterval(() => { if (window.tttRealtime?.connected && !code) syncClub(); }, 15000);
