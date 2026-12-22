// The server estimates presence from the most recent heartbeat.
(() => {
  if (location.hostname === "127.0.0.1" && location.port === "43808") return;
  let waiting = false;
  let timer;
  async function heartbeat() {
    if (waiting) return;
    waiting = true;
    try {
      const r = await fetch("/api/social/presence", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: "{}",
        cache: "no-store",
        signal: AbortSignal.timeout(4000)
      });
      if (r.status === 401) clearInterval(timer);
    } catch {} finally { waiting = false; }
  }
  timer = setInterval(heartbeat, 10000);
  heartbeat();
  window.addEventListener("online", heartbeat);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") heartbeat();
  });
})();
