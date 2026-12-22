"use strict";
const lines = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
function result(b) {
  for (const line of lines) {
    if (b[line[0]] && line.every((i) => b[i] === b[line[0]]))
      return { winner: b[line[0]], line };
  }
  return b.every(Boolean) ? { winner: "draw", line: [] } : null;
}
function available(b) {
  return b.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
}
function minimax(b, turn, depth = 0) {
  const r = result(b);
  if (r)
    return r.winner === "O" ? 10 - depth : r.winner === "X" ? depth - 10 : 0;
  const scores = available(b).map((i) => {
    b[i] = turn;
    const s = minimax(b, turn === "O" ? "X" : "O", depth + 1);
    b[i] = "";
    return s;
  });
  return turn === "O" ? Math.max(...scores) : Math.min(...scores);
}
function choose(b, level) {
  const free = available(b);
  if (!free.length || result(b)) return -1;
  const random = () => free[Math.floor(Math.random() * free.length)];
  if (level === "easy") return random();
  if (level === "medium") {
    for (const mark of ["O", "X"])
      for (const i of free) {
        const copy = b.slice();
        copy[i] = mark;
        if (result(copy)?.winner === mark) return i;
      }
    return random();
  }
  let best = -Infinity,
    choice = free[0];
  for (const i of free) {
    const copy = b.slice();
    copy[i] = "O";
    const score = minimax(copy, "X", 1);
    if (score > best) {
      best = score;
      choice = i;
    }
  }
  return choice;
}
if (typeof module !== "undefined") module.exports = { result, choose, minimax };
if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id),
    cells = [...document.querySelectorAll(".btn")];
  const bot = new URLSearchParams(location.search).get("mode") === "bot";
  let level = $("difficulty").value,
    moves = [],
    timer = null,
    score = { X: 0, O: 0, draw: 0 };
  // Scores belong to this visit only. Never read or write persistent
  // storage; different bot difficulties retain separate in-memory totals.
  const scores = new Map();
  const key = () => bot ? level : "local";
  function selectScore() {
    if (!scores.has(key())) scores.set(key(), { X: 0, O: 0, draw: 0 });
    score = scores.get(key());
  }
  function board() {
    const b = Array(9).fill("");
    moves.forEach((i, n) => (b[i] = n % 2 ? "O" : "X"));
    return b;
  }
  function turn() {
    return moves.length % 2 ? "O" : "X";
  }
  function render() {
    const b = board(),
      r = result(b);
    cells.forEach((c, i) => {
      c.textContent = b[i];
      c.setAttribute("aria-label", `Ячейка ${i + 1}: ${b[i] || "свободна"}`);
      c.classList.toggle("mark-x", b[i] === "X");
      c.classList.toggle("mark-o", b[i] === "O");
      c.classList.toggle("winning-cell", !!r?.line.includes(i));
      c.classList.toggle("draw-cell", r?.winner === "draw");
      c.disabled = !!b[i] || !!r || (bot && turn() === "O");
    });
    const status = document.querySelector(".winner-text");
    status.classList.toggle("match-finished", !!r);
    status.textContent = r
      ? r.winner === "draw"
        ? "Ничья!"
        : bot
          ? r.winner === "X"
            ? "Ты победил!"
            : "Бот победил!"
          : `Победил игрок ${r.winner}`
      : bot && turn() === "O"
        ? "Бот думает…"
        : `Ход игрока ${turn()}`;
    $("scorePlayer1").textContent = score.X;
    $("scorePlayer2").textContent = score.O;
    $("drawPlayers").textContent = score.draw;
    $("back").disabled = !moves.length || !!r;
  }
  function play(i) {
    if (!Number.isInteger(i) || i < 0 || i > 8 || result(board()) || board()[i]) return;
    moves.push(i);
    const r = result(board());
    if (r) {
      score[r.winner]++;
    }
    render();
    if (!r && bot && turn() === "O")
      timer = setTimeout(() => {
        timer = null;
        play(choose(board(), level));
      }, 350);
  }
  function reset() {
    clearTimeout(timer);
    timer = null;
    moves = [];
    render();
  }
  $("modeTitle").textContent = bot ? "ИГРА С БОТОМ" : "ДУЭЛЬ ДЛЯ ДВОИХ";
  $("difficultyBox").hidden = !bot;
  document.title = bot ? "Игра с ботом" : "Два игрока";
  if (bot) {
    $("player1").textContent = "Ты (X)";
    $("player2").textContent = "Бот (O)";
  }
  $("difficulty").onchange = () => {
    level = $("difficulty").value;
    selectScore();
    reset();
  };
  cells.forEach(
    (c, i) =>
      (c.onclick = () => {
        if (!bot || turn() === "X") play(i);
      }),
  );
  $("reset").onclick = reset;
  $("back").onclick = () => {
    if (result(board()) || !moves.length) return;
    clearTimeout(timer);
    timer = null;
    if (bot && turn() === "X") moves.pop();
    moves.pop();
    render();
  };
  selectScore();
  render();
  // A cached history page is also a new visit, not an old match.
  window.addEventListener("pagehide", () => { clearTimeout(timer); timer = null; });
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    scores.clear();
    selectScore();
    reset();
  });
}
