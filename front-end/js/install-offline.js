(() => {
  if (location.hostname === "127.0.0.1" && location.port === "43808") return;
  const status = document.getElementById("offlineReady"),
    button = document.getElementById("offlineUpdate");
  const say = (t) => {
    if (status) status.textContent = t;
  };
  if (!("serviceWorker" in navigator)) {
    say("Офлайн недоступен: нужен HTTPS или localhost.");
    return;
  }
  let reg,
    busy = false;
  async function check() {
    if (busy) return;
    busy = true;
    try {
      reg = await navigator.serviceWorker.register("/sw.js", {
        updateViaCache: "none",
      });
      const active =
        reg.active ||
        (await Promise.race([
          navigator.serviceWorker.ready.then((r) => r.active),
          new Promise((_, reject) =>
            setTimeout(() => reject(Error("Установка не завершилась")), 12000),
          ),
        ]));
      const result = await new Promise((resolve, reject) => {
        const channel = new MessageChannel();
        const timer = setTimeout(() => {
          channel.port1.close();
          reject(Error("Нет ответа от Service Worker"));
        }, 12000);
        channel.port1.onmessage = (e) => {
          clearTimeout(timer);
          channel.port1.close();
          resolve(e.data);
        };
        active.postMessage({ type: "OFFLINE_CHECK" }, [channel.port2]);
      });
      say(
        result.ready
          ? "✓ Готово к офлайн-работе"
          : "Офлайн не готов: " + (result.error || "не все файлы сохранены"),
      );
    } catch (e) {
      say("Офлайн не готов: " + e.message);
    } finally {
      busy = false;
    }
  }
  navigator.serviceWorker.addEventListener("controllerchange", check);
  if (button)
    button.onclick = async () => {
      button.disabled = true;
      say("Проверяем обновления…");
      try {
        if (!reg) await check();
        if (reg) await reg.update();
        await check();
      } catch (e) {
        say("Обновление недоступно: " + e.message);
      } finally {
        button.disabled = false;
      }
    };
  check();
  window.addEventListener("online", check);
})();
