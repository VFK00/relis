// Injecté dans la page de test (contexte page) via script.evaluate.
window.__st = (el) => {
  if (typeof el === 'string') el = document.querySelector(el);
  const f = el.getBoundingClientRect();
  const badges = [...document.querySelectorAll('[data-relis="root"] .relis-badge')].filter((b) => b.style.display !== 'none');
  const near = badges.find((b) => { const r = b.getBoundingClientRect(); return r.right > f.left && r.left < f.right + 10 && r.bottom > f.top && r.top < f.bottom + 10; });
  const lines = [...document.querySelectorAll('[data-relis="root"] .relis-underline')].filter((u) => { const r = u.getBoundingClientRect(); return r.right > f.left - 3 && r.left < f.right + 3 && r.bottom > f.top - 3 && r.top < f.bottom + 3; }).length;
  const m = near && /(\d+) suggestion/.exec(near.title);
  return { badge: near ? near.textContent : null, cls: near ? near.className : null, title: near ? near.title : null, count: near ? (m ? Number(m[1]) : near.textContent === '✓' ? 0 : null) : null, lines, overlayNodes: document.querySelectorAll('[data-relis="root"] *').length };
};
window.__waitStable = async (sel, timeout = 20000, stableMs = 800) => {
  const t0 = performance.now(); let last = null, since = performance.now();
  while (performance.now() - t0 < timeout) {
    const s = window.__st(sel);
    const key = JSON.stringify([s.badge, s.cls, s.lines]);
    if (key !== last) { last = key; since = performance.now(); }
    else if (s.cls && !/busy/.test(s.cls) && s.badge !== null && performance.now() - since > stableMs) return { ...s, ms: Math.round(since - t0) };
    await new Promise((r) => setTimeout(r, 25));
  }
  return { ...window.__st(sel), timeout: true, ms: Math.round(performance.now() - t0) };
};
window.__badgeOf = (sel) => {
  const el = document.querySelector(sel); const f = el.getBoundingClientRect();
  return [...document.querySelectorAll('[data-relis="root"] .relis-badge')].filter((b) => b.style.display !== 'none').find((b) => { const r = b.getBoundingClientRect(); return r.right > f.left && r.left < f.right + 10 && r.bottom > f.top && r.top < f.bottom + 10; });
};
'ok';
