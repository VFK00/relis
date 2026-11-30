import * as ff from './ff.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const ev = (x) => ff.evaluate(x);
const out = {};
await ff.start();
try {
  await ff.goto('many.html'); await ev(readFileSync('ff-helpers.js', 'utf8'));
  out.rssAvant = ff.firefoxRssMB();
  await ev('__resetLag()');
  const t0 = Date.now();
  for (let i = 0; i < 500; i++) await ff.realClick(`document.getElementById('m${i}')`);
  out.clicsMs = Date.now() - t0;
  out.lagClics = JSON.parse(await ev('JSON.stringify(__lag)'));
  await ff.sleep(8000);
  out.etat = JSON.parse(await ev(`(() => { const els = [...document.querySelectorAll('textarea.m')]; const st = els.map(e => __st(e)); return JSON.stringify({ withBadge: st.filter(s => s.badge !== null).length, withCount: st.filter(s => s.count > 0).length, sumCount: st.reduce((a, s) => a + (s.count ?? 0), 0), busy: st.filter(s => /busy/.test(s.cls ?? '')).length, errors: st.filter(s => /error/.test(s.cls ?? '')).length, overlayNodes: document.querySelectorAll('[data-relis="root"] *').length, mirrors: document.querySelectorAll('.relis-mirror').length }); })()`));
  await ev('__resetLag()');
  const t1 = Date.now();
  await ev(`(async () => { for (let i = 0; i < 100; i++) { window.scrollBy(0, 200); await new Promise(r => requestAnimationFrame(r)); } for (let i = 0; i < 100; i++) { window.scrollBy(0, -200); await new Promise(r => requestAnimationFrame(r)); } })()`);
  out.scroll200FramesMs = Date.now() - t1; out.lagScroll = JSON.parse(await ev('JSON.stringify(__lag)'));
  // redimensionnement de la fenêtre : recalcul de 500 calques
  await ev('__resetLag()');
  const t2 = Date.now();
  for (const w of [900, 1200, 800, 1280]) { await ff.send('browsingContext.setViewport', { context: ff.context, viewport: { width: w, height: 800 } }); await ff.sleep(300); }
  out.resizeMs = Date.now() - t2; out.lagResize = JSON.parse(await ev('JSON.stringify(__lag)'));
  out.rssApres = ff.firefoxRssMB();
} catch (e) { out.error = String(e.message); } finally {
  out.console = ff.consoleLog.filter((l) => l.level !== 'debug').slice(0, 30);
  writeFileSync('results-ff-500b.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1)); await ff.stop();
}
