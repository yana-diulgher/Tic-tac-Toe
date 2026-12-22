// Native WebSocket: server sends invalidation signals, not private data.
(() => {
  let socket = null, timer = null, enabled = false, delay = 1000, suspended = false;
  const ready = () => typeof WebSocket !== "undefined" && socket?.readyState === WebSocket.OPEN;
  function clear() {
    clearTimeout(timer);
    timer = null;
    const old = socket;
    socket = null;
    if (old && old.readyState < WebSocket.CLOSING) old.close();
  }
  function schedule() {
    if (!enabled || suspended || timer || navigator.onLine === false) return;
    timer = setTimeout(() => { timer = null; connect(); }, delay);
    delay = Math.min(delay * 2, 15000);
  }
  function connect() {
    if (!enabled || suspended || socket || !("WebSocket" in window) || navigator.onLine === false) return;
    const url = new URL("/ws", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    let ws;
    try { ws = new WebSocket(url.href); } catch { schedule(); return; }
    socket = ws;
    ws.onopen = () => {
      if (socket !== ws) return;
      delay = 1000;
      window.dispatchEvent(new Event("ttt:socket"));
    };
    ws.onmessage = (event) => {
      if (socket !== ws) return;
      try {
        if (JSON.parse(event.data).type === "refresh")
          window.dispatchEvent(new Event("ttt:refresh"));
      } catch {}
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      window.dispatchEvent(new Event("ttt:socket"));
      schedule();
    };
    ws.onerror = () => {}; // close handles retry; HTTP polling remains available.
  }
  window.tttRealtime = {
    get connected() { return ready(); },
    start() { enabled = true; if (!timer) connect(); },
    stop() { enabled = false; clear(); delay = 1000; }
  };
  window.addEventListener("online", () => { clearTimeout(timer); timer = null; connect(); });
  window.addEventListener("offline", clear);
  window.addEventListener("pagehide", () => { suspended = true; clear(); });
  window.addEventListener("pageshow", () => { suspended = false; connect(); });
})();
