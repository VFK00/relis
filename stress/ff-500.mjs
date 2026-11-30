import * as ff from './ff.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const ev = (x) => ff.evaluate(x);
const out = {};
await ff.start();
try {
  await ff.goto('many.html'); await ev(readFileSync('ff-helpers.js', 'utf8'));
  const rss0 = ff.firefoxRssMB();
  await ff.realClick(`document.getElementById('m0')`); await ff.sleep(1500);
  out.premier = await ev(`JSON.stringify(__st('#m0'))`);
  await ev('__resetLag()');
  const t0 = Date.now();
  out.apresFocus = JSON.parse(await ev(`(async () => { const els = [...document.querySelectorAll('textarea.m')]; for (const el of els) { el.focus(); await new Promise(r => setTimeout(r, 20)); } await new Promise(r => setTimeout(r, 10000)); const st = els.map(e => __st(e)); return JSON.stringify({ withBadge: st.filter(s => s.badge !== null).length, withCount: st.filter(s => s.count > 0).length, sumCount: st.reduce((a, s) => a + (s.count ?? 0), 0), busy: st.filter(s => /busy/.test(s.cls ?? '')).length, errors: st.filter(s => /error/.test(s.cls ?? '')).length, overlayNodes: document.querySelectorAll('[data-relis="root"] *').length, mirrors: document.querySelectorAll('.relis-mirror').length, visibleBadges: document.querySelectorAll('.relis-badge:not([style*="none"])').length }); })()`));
  out.focusMs = Date.now() - t0; out.lagFocus = JSON.parse(await ev('JSON.stringify(__lag)'));
  await ev('__resetLag()');
  const t1 = Date.now();
  await ev(`(async () => { for (let i = 0; i < 100; i++) { window.scrollBy(0, 200); await new Promise(r => requestAnimationFrame(r)); } for (let i = 0; i < 100; i++) { window.scrollBy(0, -200); await new Promise(r => requestAnimationFrame(r)); } })()`);
  out.scroll200FramesMs = Date.now() - t1; out.lagScroll = JSON.parse(await ev('JSON.stringify(__lag)'));
  out.rssAvant = rss0; out.rssApres = ff.firefoxRssMB();
  // Annuler après Tout corriger dans contenteditable : Ctrl+Z natif
  await ff.goto('traps.html'); await ev(readFileSync('ff-helpers.js', 'utf8'));
  const html0 = await ev(`document.querySelector('#ce-fmt').innerHTML`);
  await ff.realClick(`document.querySelector('#ce-fmt')`); await ev(`__waitStable('#ce-fmt', 15000)`);
  await ff.realClick(`__badgeOf('#ce-fmt')`); await ff.sleep(400);
  await ff.realClick(`document.querySelector('.relis-btn-all')`); await ff.sleep(700);
  out.ceCorrige = await ev(`document.querySelector('#ce-fmt').innerHTML`);
  for (let i = 0; i < 12; i++) { await ff.keyCombo('', 'z'); await ff.sleep(100); }
  await ff.sleep(500);
  out.ceApres12CtrlZ = await ev(`document.querySelector('#ce-fmt').innerHTML`);
  out.ctrlZRestaure = out.ceApres12CtrlZ === html0;
  // Une seule correction (bulle, bouton principal) sur un mot en gras suivi d'une espace
  await ff.goto('traps.html'); await ev(readFileSync('ff-helpers.js', 'utf8'));
  await ev(`document.querySelector('#ce-fmt').innerHTML = '<p>Je suis <b>aller</b> a la plage.</p>'`);
  await ff.realClick(`document.querySelector('#ce-fmt')`); await ev(`__waitStable('#ce-fmt', 15000)`);
  await ff.realClick(`__badgeOf('#ce-fmt')`); await ff.sleep(400);
  out.uneCorrectionBouton = await ev(`document.querySelector('.relis-popover .relis-btn-primary')?.textContent ?? document.querySelector('.relis-popover')?.innerText`);
  if (await ev(`Boolean(document.querySelector('.relis-popover .relis-btn-primary'))`)) { await ff.realClick(`document.querySelector('.relis-popover .relis-btn-primary')`); await ff.sleep(600); }
  out.uneCorrectionHTML = await ev(`document.querySelector('#ce-fmt').innerHTML`);
} catch (e) { out.error = String(e.message); } finally {
  out.console = ff.consoleLog.filter((l) => l.level !== 'debug').slice(0, 30);
  writeFileSync('results-ff-500.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1)); await ff.stop();
}
