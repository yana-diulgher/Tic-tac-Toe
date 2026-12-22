// The installed apps serve the very same profile.html from their loopback
// module whenever the common server is unavailable. No settings/login proxy.
if (location.origin === "http://127.0.0.1:43808") {
  const by = id => document.getElementById(id);
  function showGuestOffline() {
    by("connectionState").textContent = "ГОСТЕВОЙ РЕЖИМ · ОФЛАЙН";
    by("nickname").textContent = "Гость";
    by("avatar").textContent = "Г";
    by("uid").textContent = "Играй без регистрации";
    by("joined").textContent = "На этом устройстве";
    by("logout").textContent = "Войти / регистрация";
    by("status").textContent = "Нет подключения к игровому серверу.";
  }
  const initialUnavailable = new URLSearchParams(location.search).has("unavailable");
  if (initialUnavailable || navigator.onLine === false) showGuestOffline();
  const unavailable = "Нет подключения к интернету или игровой сервер недоступен. Два игрока, бот и LAN работают без интернета.";
  let pending = null, selected = null, leaving = false;
  async function probe() {
    if (navigator.onLine === false) return null;
    if (!pending) pending = (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8500);
        let r;
        try { r = await fetch("/native/status", { cache: "no-store", signal: controller.signal }); }
        finally { clearTimeout(timer); }
        if (!r.ok) return null;
        const data = await r.json();
        return data.online && data.serverUrl ? data.serverUrl : null;
      } catch { return null; }
    })().finally(() => { pending = null; });
    return pending;
  }
  async function reconnect(target) {
    if (leaving) return;
    if (target) { selected = target; by("status").textContent = "Проверяем подключение…"; }
    const origin = await probe();
    if (leaving) return;
    const action = selected;
    selected = null;
    if (origin && navigator.onLine !== false) {
      leaving = true;
      if (by("connectionDialog").open) by("connectionDialog").close();
      location.assign(origin + (action || "/profile"));
    } else {
      showGuestOffline();
      if (action) tttConnectionDialog(unavailable);
    }
  }
  by("noticeOpen").onclick = () => reconnect("/profile?action=notices");
  by("logout").onclick = () => reconnect("/profile?action=login");
  by("avatarEdit").onclick = () => reconnect("/profile?action=avatar");
  document.querySelectorAll('a[href^="/online"]').forEach(a => a.onclick = e => {
    e.preventDefault();
    reconnect(a.getAttribute("href"));
  });
  document.querySelectorAll('a[href^="/game"], a[href="/lan"]').forEach(a => a.addEventListener("click", () => { leaving = true; }));
  // A failure after navigating to the remote server should not cause an
  // immediate reload loop; retry while the user is on the guest profile.
  if (!initialUnavailable) reconnect();
  setInterval(() => reconnect(), 20000);
  window.addEventListener("online", () => reconnect());
  window.addEventListener("offline", () => {
    showGuestOffline();
    if (selected) { selected = null; tttConnectionDialog(unavailable); }
  });
  window.addEventListener("pagehide", () => { leaving = true; });
  window.addEventListener("pageshow", e => { if (e.persisted) { leaving = false; reconnect(); } });
} else {
async function social(action, data, signal) {
  if (!serverAvailable || !authenticated) {
    throw Error("Функция недоступна");
  }
  const r = await fetch(
    "/api/social/" + action,
    data === undefined
      ? { cache: "no-store", signal }
      : {
          method: "POST",
          signal,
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
  renderAvatar(p);
  if (currentProfile && currentProfile.id === p.id) {
    currentProfile.image = p.image || "";
    storeProfile(currentProfile);
  }
}
const by = (id) => document.getElementById(id);
by("avatarEdit").onclick = async () => {
  if (await checkAccountForAction()) by("avatarDialog").showModal();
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
let noticeBusy = false, noticeLeaving = false, noticeRevision = 0;
function clearNoticeError() {
  by("noticeError").textContent = "";
  by("noticeError").hidden = true;
}
function reportNoticeError(error) {
  if (noticeLeaving || !by("noticeDialog").open) return;
  const message = error?.message || "";
  const networkError = navigator.onLine === false ||
    ["AbortError", "TypeError", "SyntaxError"].includes(error?.name) ||
    /failed to fetch|networkerror|network request failed|load failed/i.test(message);
  const el = by("noticeError");
  el.textContent = networkError
    ? "Нет связи с игровым сервером. Проверь подключение и попробуй снова."
    : message || "Не удалось выполнить действие. Попробуй снова.";
  el.hidden = false;
}
async function notices() {
  if (noticeBusy || noticeLeaving) return;
  const revision = ++noticeRevision;
  const { items } = await social("notifications");
  if (noticeBusy || noticeLeaving || revision !== noticeRevision) return;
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
        // Realtime refreshes must not replace action buttons while a write
        // is pending, nor issue another notification GET during navigation.
        if (noticeBusy || noticeLeaving) return;
        noticeBusy = true;
        ++noticeRevision;
        b.disabled = true;
        clearNoticeError();
        let succeeded = false;
        try {
          const destination = await fn();
          if (typeof destination === "string") {
            noticeLeaving = true;
            by("noticeDialog").close();
            location.assign(destination);
            return;
          }
          succeeded = true;
        } catch (error) {
          noticeLeaving = false;
          reportNoticeError(error);
        } finally {
          noticeBusy = false;
          if (!noticeLeaving) b.disabled = false;
        }
        if (succeeded && !noticeLeaving) {
          try { await notices(); }
          catch (error) { reportNoticeError(error); }
        }
      };
      row.append(b);
    }
    const remove = signal => social("notification_delete", { id: n.id }, signal);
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
        // The room has already been joined. A failed notification cleanup
        // must not prevent entry into the room or be reported as a failed join.
        const cleanupController = new AbortController();
        const cleanupTimer = setTimeout(() => cleanupController.abort(), 5000);
        try { await remove(cleanupController.signal); } catch {}
        finally { clearTimeout(cleanupTimer); }
        return "/online?room=" + encodeURIComponent(n.room);
      });
      button("Отклонить", remove);
    } else button("Удалить", remove);
    el.append(row);
  }
  window.tttPaginate?.("notices");
}
by("noticeOpen").onclick = async () => {
  if (!(await checkAccountForAction())) return;
  clearNoticeError();
  if (!by("noticeDialog").open) by("noticeDialog").showModal();
  notices().catch(reportNoticeError);
};
setInterval(() => {
  if (serverAvailable && authenticated && !window.tttRealtime?.connected) notices().catch(() => {});
}, 5000);
window.addEventListener("pageshow", event => {
  if (event.persisted) {
    noticeLeaving = false;
    noticeBusy = false;
    ++noticeRevision;
    notices().catch(() => {});
  }
});

let unreadBusy = false, unreadPending = false;
function renderUnread(count) {
  const badge = by("chatBadge");
  badge.hidden = !Number.isInteger(count) || count <= 0;
  by("chatBadgeCount").textContent = String(count || 0);
  by("chatNav").setAttribute("aria-label", count > 0 ? `Чат, непрочитанных: ${count}` : "Чат");
}
async function refreshUnread() {
  if (!serverAvailable || !authenticated || noticeLeaving) return;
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

let pendingAction = new URLSearchParams(location.search).get("action");
if (pendingAction && !["login","notices","avatar"].includes(pendingAction)) pendingAction = null;
function consumeAction() {
  const action = pendingAction;
  pendingAction = null;
  if (!action) return;
  history.replaceState(null, "", "/profile");
  if (!authenticated) { if(action === "login") location.assign("/login"); else showConnection(); return; }
  if (action === "notices") by("noticeOpen").click();
  if (action === "avatar") by("avatarEdit").click();
}
let serverAvailable = false,
  authenticated = false,
  currentProfile = null,
  checking = false,
  profileFailures = 0,
  retryTimer = null;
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
let avatarKey = null;
function setText(id, value) {
  const element = by(id), text = String(value);
  if (element.textContent !== text) element.textContent = text;
}
function renderAvatar(p) {
  const image = p?.image || "";
  const initial = p ? Array.from(p.username)[0].toUpperCase() : "Г";
  const key = image ? "image:" + image : "letter:" + initial;
  if (avatarKey === key) return;
  avatarKey = key;
  const a = by("avatar");
  a.replaceChildren();
  if (image) {
    const i = document.createElement("img");
    i.src = image;
    i.alt = "Фото профиля";
    a.append(i);
  } else a.textContent = initial;
}
function renderProfile(p) {
  currentProfile = p;
  if (!serverAvailable || !authenticated) renderUnread(0);
  setText("nickname", p ? p.username : "Гость");
  setText("uid", p ? "ID: #" + p.id : "Играй без регистрации");
  setText("joined", p
    ? "Дата регистрации: " + p.created_at.slice(0, 10).split("-").reverse().join(".")
    : "На этом устройстве");
  setText("rating", p ? p.rating : "—");
  renderAvatar(p);
  setText("connectionState", serverAvailable
    ? authenticated ? "ЛИЧНЫЙ КАБИНЕТ · СЕТЬ" : "ГОСТЕВОЙ РЕЖИМ"
    : "ГОСТЕВОЙ РЕЖИМ · ОФЛАЙН");
  setText("status", serverAvailable ? "" : "Нет подключения к игровому серверу.");
  setText("logout", authenticated ? "Выйти" : "Войти / регистрация");
  if (!serverAvailable || !authenticated) {
    setText("noticeCount", "");
    for (const id of ["noticeDialog","avatarDialog"]) if (by(id).open) by(id).close();
  }
}
function showConnection() {
  tttConnectionDialog(
    serverAvailable
      ? "Для этой функции необходимо войти в аккаунт."
      : "Нет подключения к интернету или игровой сервер недоступен. Два игрока, бот и LAN доступны в приложении.",
    serverAvailable ? "Требуется вход" : "Нет подключения",
  );
}
async function checkAccountForAction() {
  if (navigator.onLine === false) {
    goOffline(); showConnection(); return false;
  }
  try {
    const r = await tttFetch("/api/me");
    if (r.status === 401) {
      serverAvailable = true; authenticated = false;
      window.tttRealtime?.stop(); renderProfile(null);
      showConnection(); return false;
    }
    if (!r.ok) throw Error();
    if (!serverAvailable || !authenticated) await refreshProfile();
    if (serverAvailable && authenticated) return true;
    showConnection(); return false;
  } catch {
    if (serverAvailable && navigator.onLine !== false) {
      tttConnectionDialog("Не удалось связаться с игровым сервером. Попробуй ещё раз.");
      refreshProfile();
    } else { goOffline(); showConnection(); }
    return false;
  }
}
async function refreshProfile() {
  if (navigator.onLine === false) { goOffline(); return; }
  if (checking || noticeLeaving) return;
  checking = true;
  try {
    const r = await tttFetch("/api/me");
    if (navigator.onLine === false) throw Error();
    if (r.status === 401) {
      profileFailures = 0;
      clearTimeout(retryTimer); retryTimer = null;
      serverAvailable = true;
      authenticated = false;
      window.tttRealtime?.stop();
      clearProfile();
      renderProfile(null);
      consumeAction();
      return;
    }
    if (!r.ok) throw Error();
    const { profile: p } = await r.json();
    if (!p?.id || navigator.onLine === false) throw Error();
    const old = cachedProfile();
    p.image = old?.id === p.id ? old.image : "";
    p.validUntil = Date.now() + 12 * 60 * 60 * 1000;
    profileFailures = 0;
    clearTimeout(retryTimer); retryTimer = null;
    serverAvailable = true;
    authenticated = true;
    window.tttRealtime?.start();
    storeProfile(p);
    renderProfile(p);
    consumeAction();
    photo().catch(() => {});
    notices().catch(() => {});
    refreshUnread();
  } catch {
    // A single slow request is not proof that the server is offline.
    // After a confirmed online state, keep the layout and retry once.
    if (navigator.onLine === false || !serverAvailable || ++profileFailures >= 2) {
      goOffline();
    } else {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { retryTimer = null; refreshProfile(); }, 1800);
    }
  } finally {
    checking = false;
  }
}
by("logout").onclick = async () => {
  if (!serverAvailable || !authenticated) {
    // This is a login button; do not log out an existing session if it
    // was restored while reconnecting.
    if (navigator.onLine === false) { goOffline(); showConnection(); return; }
    try {
      const r = await tttFetch("/api/me");
      if (r.status === 401) { location.assign("/login"); return; }
      if (!r.ok) throw Error();
      await refreshProfile();
    } catch { goOffline(); showConnection(); }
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
    serverAvailable = false;
    authenticated = false;
    window.tttRealtime?.stop();
    renderProfile(null);
    showConnection();
  }
};
function goOffline() {
  profileFailures = 0;
  clearTimeout(retryTimer); retryTimer = null;
  serverAvailable = false;
  authenticated = false;
  window.tttRealtime?.stop();
  renderProfile(null);
}
// The HTML starts with a neutral loading state; do not paint a fake
// offline profile before the first real response.
refreshProfile();
setInterval(refreshProfile, 15000);
window.addEventListener("online", refreshProfile);
window.addEventListener("offline", goOffline);
window.addEventListener("pagehide", () => { clearTimeout(retryTimer); retryTimer = null; });


if (!["/", "/profile", "/html/profile.html"].includes(location.pathname))
  history.replaceState(null, "", "/profile");

}
