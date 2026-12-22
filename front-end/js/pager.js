// Paginate non-chat lists by their actual available height. Keep the current
// page across background data refreshes; remeasure after viewport changes.
(() => {
  const states = new WeakMap();
  function render(state) {
    const {list, controls, items} = state;
    if (!list.isConnected || list.clientHeight <= 0) return;
    const capacity = list.clientHeight;
    if (!items.length) {
      controls.classList.remove("has-pages");
      return;
    }
    const gap = Number.parseFloat(getComputedStyle(list).rowGap) || 0;
    list.replaceChildren(...items);
    const heights = items.map(node => Math.ceil(node.getBoundingClientRect().height));
    const pages = [];
    let page = [], height = 0;
    for (let i = 0; i < items.length; i++) {
      const extra = heights[i] + (page.length ? gap : 0);
      if (page.length && height + extra > capacity) {
        pages.push(page);
        page = [];
        height = 0;
      }
      height += heights[i] + (page.length ? gap : 0);
      page.push(items[i]);
    }
    if (page.length) pages.push(page);
    state.page = Math.min(state.page, pages.length - 1);
    list.replaceChildren(...pages[state.page]);
    controls.classList.toggle("has-pages", pages.length > 1);
    state.prev.disabled = state.page === 0;
    state.next.disabled = state.page === pages.length - 1;
    state.label.textContent = `${state.page + 1} / ${pages.length}`;
  }
  function schedule(state) {
    cancelAnimationFrame(state.frame);
    state.frame = requestAnimationFrame(() => render(state));
  }
  window.tttPaginate = (id, reset = false) => {
    const list = document.getElementById(id);
    if (!list) return;
    const controls = list.parentElement.querySelector(".list-pages");
    if (!controls) return;
    let state = states.get(list);
    if (!state) {
      const prev = document.createElement("button");
      const next = document.createElement("button");
      const label = document.createElement("span");
      prev.type = next.type = "button";
      prev.textContent = "‹";
      next.textContent = "›";
      prev.setAttribute("aria-label", "Предыдущая страница");
      next.setAttribute("aria-label", "Следующая страница");
      label.setAttribute("aria-live", "polite");
      controls.append(prev, label, next);
      state = {list, controls, prev, next, label, items: [], page: 0, frame: 0};
      states.set(list, state);
      prev.onclick = () => { state.page = Math.max(0, state.page - 1); render(state); };
      next.onclick = () => { state.page++; render(state); };
      const observer = new ResizeObserver(() => schedule(state));
      observer.observe(list);
    }
    state.items = Array.from(list.children);
    if (reset) state.page = 0;
    // Render synchronously during the data update so long lists do not flash.
    render(state);
  };
})();
