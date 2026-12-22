async function social(action, data) {
  if (!serverAvailable || !authenticated) {
    throw Error("Функция недоступна");
  }
  const r = await fetch(
    "/api/social/" + action,
    data === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  const j = await r.json();
  if (!r.ok) throw Error(j.error);
  return j;
}
async function photo() {
  const { profile: p } = await social("profile");
  if (!authenticated || currentProfile?.id !== p.id) return;
  const a = document.getElementById("avatar");
  a.replaceChildren();
  if (p.image) {
    const i = document.createElement("img");
    i.src = p.image;
    i.alt = "Фото профиля";
    a.append(i);
  } else a.textContent = p.username[0].toUpperCase();
  if (currentProfile && currentProfile.id === p.id) {
    currentProfile.image = p.image || "";
    storeProfile(currentProfile);
  }
}
const by = (id) => document.getElementById(id);
by("avatarEdit").onclick = () => {
  if (serverAvailable && authenticated) by("avatarDialog").showModal();
  else showConnection();
};
by("avatarSave").onclick = async () => {
  try {
    const f = by("avatarFile").files[0];
    if (!f || !f.type.startsWith("image/") || f.size > 10000000)
      throw Error("Выберите изображение до 10 МБ");
    const bitmap = await createImageBitmap(f);
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const side = Math.min(bitmap.width, bitmap.height);
    c.getContext("2d").drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      256,
      256,
    );
    bitmap.close();
    await social("avatar", { image: c.toDataURL("image/jpeg", 0.8) });
    await photo();
    by("avatarDialog").close();
  } catch (e) {
    by("avatarError").textContent = e.message;
  }
};
by("avatarRemove").onclick = async () => {
  try {
    await social("avatar", { image: "" });
    await photo();
    by("avatarDialog").close();
  } catch (e) {
    by("avatarError").textContent = e.message;
  }
};
function dateLabel(value) {
  const d = new Date(value.replace(" ", "T") + "Z");
  return isNaN(d)
    ? value
    : d.toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}
async function notices() {
  const { items } = await social("notifications");
  by("noticeCount").textContent = items.length ? "(" + items.length + ")" : "";
  if (!by("noticeDialog").open) return;
  const el = by("notices");
  el.replaceChildren();
  if (!items.length) el.textContent = "Нет уведомлений";
  for (const n of items) {
    const row = document.createElement("div");
    row.className = "entry";
    const t = document.createElement("span");
    t.textContent = n.body + " · " + dateLabel(n.created);
    row.append(t);
    function button(label, fn) {
      const b = document.createElement("button");
      b.className = "button button-secondary";
      b.textContent = label;
      b.onclick = async () => {
        b.disabled = true;
        try {
          await fn();
          await notices();
        } catch (e) {
          b.disabled = false;
          alert(e.message);
        }
      };
      row.append(b);
    }
    const remove = () => social("notification_delete", { id: n.id });
    if (n.kind === "friend") {
      for (const [label, action] of [
        ["Принять", "accept"],
        ["Отклонить", "reject"],
      ])
        button(label, async () => {
          await social(action, { user: n.sender });
          await remove();
        });
    } else if (n.kind === "invite") {
      button("Присоединиться", async () => {
        await social("join", { code: n.room });
        await remove();
        location.href = "/online?room=" + encodeURIComponent(n.room);
      });
      button("Отклонить", remove);
    } else button("Удалить", remove);
    el.append(row);
  }
  window.tttPaginate?.("notices");
}
by("noticeOpen").onclick = () => {
  if (!serverAvailable || !authenticated) {
    showConnection();
    return;
  }
  by("noticeDialog").showModal();
  notices().catch((e) => (by("notices").textContent = e.message));
};
setInterval(() => {
  if (serverAvailable && authenticated && !window.tttRealtime?.connected) notices().catch(() => {});
}, 5000);

let unreadBusy = false, unreadPending = false;
function renderUnread(count) {
  const badge = by("chatBadge");
  badge.hidden = !Number.isInteger(count) || count <= 0;
  by("chatBadgeCount").textContent = String(count || 0);
  by("chatNav").setAttribute("aria-label", count > 0 ? `Чат, непрочитанных: ${count}` : "Чат");
}
async function refreshUnread() {
  if (!serverAvailable || !authenticated) return;
  if (unreadBusy) { unreadPending = true; return; }
  unreadBusy = true;
  const id = currentProfile?.id;
  try {
    const { count } = await social("unread");
    if (authenticated && currentProfile?.id === id) renderUnread(count);
  } catch {} finally {
    unreadBusy = false;
    if (unreadPending) { unreadPending = false; queueMicrotask(refreshUnread); }
  }
}
setInterval(() => { if (!window.tttRealtime?.connected) refreshUnread(); }, 3000);
window.addEventListener("ttt:refresh", () => {
  if (serverAvailable && authenticated) {
    refreshUnread();
    notices().catch(() => {});
  }
});

let serverAvailable = false,
  authenticated = false,
  currentProfile = null,
  checking = false;
const snapshotKey = "ttt-profile-snapshot-v1";
function storeProfile(p) {
  try {
    localStorage.setItem(snapshotKey, JSON.stringify(p));
  } catch {}
}
function clearProfile() {
  try {
    localStorage.removeItem(snapshotKey);
  } catch {}
}
function cachedProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(snapshotKey));
    return p && p.username && p.id && p.validUntil > Date.now() ? p : null;
  } catch {
    return null;
  }
}
function renderProfile(p) {
  currentProfile = p;
  if (!serverAvailable || !authenticated) renderUnread(0);
  by("nickname").textContent = p ? p.username : "Гость";
  by("uid").textContent = p ? "ID: #" + p.id : "Локальный профиль";
  by("joined").textContent = p
    ? "Дата регистрации: " +
      p.created_at.slice(0, 10).split("-").reverse().join(".")
    : "Играй без регистрации";
  by("rating").textContent = p ? p.rating : "—";
  const a = by("avatar");
  a.replaceChildren();
  if (p?.image) {
    const i = document.createElement("img");
    i.src = p.image;
    i.alt = "Фото профиля";
    a.append(i);
  } else a.textContent = p ? Array.from(p.username)[0].toUpperCase() : "Г";
  by("connectionState").textContent = serverAvailable
    ? authenticated
      ? "ЛИЧНЫЙ КАБИНЕТ · СЕТЬ"
      : "ГОСТЕВОЙ ПРОФИЛЬ"
    : p
      ? "ОФЛАЙН · СОХРАНЁННЫЙ ПРОФИЛЬ"
      : "ОФЛАЙН · ГОСТЬ";
  by("status").textContent = serverAvailable
    ? ""
    : "Сервер недоступен. Играй вдвоём или с ботом.";
  by("logout").textContent = authenticated
    ? "Выйти"
    : p
      ? "Перейти в гостевой режим"
      : "Войти / регистрация";
}
function showConnection() {
  tttConnectionDialog(
    serverAvailable
      ? "Для этой функции необходимо войти в аккаунт."
      : "Нет подключения к игровому серверу. Проверь Wi-Fi или интернет и убедись, что сервер запущен. Офлайн-игры доступны.",
  );
}
async function refreshProfile() {
  if (checking) return;
  checking = true;
  try {
    const r = await tttFetch("/api/me");
    if (r.status === 401) {
      serverAvailable = true;
      authenticated = false;
      window.tttRealtime?.stop();
      clearProfile();
      renderProfile(null);
      return;
    }
    if (!r.ok) throw Error();
    const { profile: p } = await r.json();
    if (!p?.id) throw Error();
    const old = cachedProfile();
    p.image = old?.id === p.id ? old.image : "";
    p.validUntil = Date.now() + 12 * 60 * 60 * 1000;
    serverAvailable = true;
    authenticated = true;
    window.tttRealtime?.start();
    storeProfile(p);
    renderProfile(p);
    photo().catch(() => {});
    notices().catch(() => {});
    refreshUnread();
  } catch {
    serverAvailable = false;
    authenticated = false;
    window.tttRealtime?.stop();
    renderProfile(cachedProfile());
  } finally {
    checking = false;
  }
}
by("logout").onclick = async () => {
  if (!serverAvailable) {
    if (currentProfile) {
      clearProfile();
      renderProfile(null);
    } else showConnection();
    return;
  }
  if (!authenticated) {
    location.assign("/login");
    return;
  }
  try {
    const r = await fetch("/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    if (!r.ok) throw Error();
    window.tttRealtime?.stop();
    clearProfile();
    location.assign("/login");
  } catch {
    showConnection();
  }
};
renderProfile(cachedProfile());
refreshProfile();
setInterval(refreshProfile, 15000);
window.addEventListener("online", refreshProfile);
window.addEventListener("offline", refreshProfile);

if (!["/", "/profile", "/html/profile.html"].includes(location.pathname))
  history.replaceState(null, "", "/profile");
