async function tttFetch(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    return await fetch(url, { cache: "no-store", signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
function tttConnectionDialog(message) {
  let d = document.getElementById("connectionDialog");
  if (!d) {
    d = document.createElement("dialog");
    d.id = "connectionDialog";
    d.innerHTML =
      '<form method="dialog"><button class="close-dialog" aria-label="Закрыть">×</button></form><h2>Нет подключения</h2><p id="connectionMessage" class="subtitle"></p><form method="dialog"><button class="button button-primary">Понятно</button></form>';
    document.body.append(d);
  }
  d.querySelector("#connectionMessage").textContent = message;
  if (!d.open) d.showModal();
}
document.addEventListener("click", async (e) => {
  const a = e.target.closest("a[href]");
  if (!a) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || !["/lan", "/online"].includes(u.pathname))
    return;
  if (u.pathname === "/lan" && navigator.userAgent.includes("TicTacToeClient")) return;
  e.preventDefault();
  try {
    const r = await tttFetch("/api/me");
    if (r.ok || r.status === 401) {
      if (u.pathname === "/online" && r.status === 401) {
        tttConnectionDialog(
          "Войди в аккаунт, чтобы использовать онлайн-функции.",
        );
        return;
      }
      location.assign(u.href);
      return;
    }
  } catch {}
  tttConnectionDialog(
    "Нет подключения к игровому серверу. Проверь Wi-Fi или интернет и запуск сервера. Ты можешь играть вдвоём или с ботом.",
  );
});
