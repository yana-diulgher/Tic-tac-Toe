document.querySelectorAll("[data-open]").forEach((b) =>
  b.addEventListener("click", () => {
    const d = document.getElementById(b.dataset.open);
    d.querySelectorAll(".dialog-error").forEach((e) => (e.textContent = ""));
    d.showModal();
  }),
);
document.querySelectorAll("dialog").forEach((d) =>
  d.addEventListener("click", (e) => {
    if (e.target === d) {
      const r = d.getBoundingClientRect();
      if (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      )
        d.close();
    }
  }),
);
