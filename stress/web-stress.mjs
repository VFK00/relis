import * as ff from './ff.mjs';
import { writeFileSync } from 'node:fs';
import { frText, FR_SENTENCES } from './corpus.mjs';
const URL0 = 'http://127.0.0.1:18173/';
const results = {};
const ev = (x) => ff.evaluate(x);
const lagJs = `window.__lag={max:0,samples:0,over50:0,over200:0,over1000:0};if(!window.__lagT){let last=performance.now();window.__lagT=setInterval(()=>{const now=performance.now();const d=now-last-10;last=now;const L=window.__lag;L.samples++;if(d>L.max)L.max=Math.round(d);if(d>50)L.over50++;if(d>200)L.over200++;if(d>1000)L.over1000++;},10);} 'ok'`;
const state = `JSON.stringify({ len: document.querySelector('textarea').value.length, marks: document.querySelectorAll('mark.hl').length, cards: document.querySelectorAll('aside li, [data-match-id], article').length, status: (document.querySelector('footer')?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 160), cta: document.querySelector('.cta')?.textContent ?? null })`;
async function waitMarks(timeout = 60000) {
  return ev(`(async () => { const t0 = performance.now(); let last = '', since = performance.now(); while (performance.now() - t0 < ${timeout}) { const s = ${state}; const k = JSON.parse(s); const key = k.marks + '|' + k.status; if (key !== last) { last = key; since = performance.now(); } else if (performance.now() - since > 1500 && !/vérif|analyse|checking|…/i.test(k.status)) return JSON.stringify({ ...k, ms: Math.round(since - t0) }); await new Promise(r => setTimeout(r, 50)); } return JSON.stringify({ ...JSON.parse(${state}), timeout: true }); })()`).then(JSON.parse);
}
async function setText(text) {
  return ev(`(() => { const t = document.querySelector('textarea'); t.focus(); t.select(); return document.execCommand('insertText', false, ${JSON.stringify(text)}); })()`);
}
async function scenario(name, fn) {
  const c0 = ff.consoleLog.length; const t0 = Date.now();
  try { results[name] = await fn(); } catch (e) { results[name] = { error: String(e.message ?? e) }; }
  results[name].console = ff.consoleLog.slice(c0).filter((l) => l.level === 'error' || l.level === 'warn').slice(0, 15);
  results[name].wallMs = Date.now() - t0; results[name].firefoxRssMB = ff.firefoxRssMB();
  console.log(`== ${name}`, JSON.stringify(results[name]).slice(0, 1500));
  writeFileSync('results-web.json', JSON.stringify(results, null, 1));
}
const info = await ff.start({ noExtension: true });
console.log(info);
try {
  for (const mode of ['local', 'api']) {
    await ff.goto(URL0);
    if (mode === 'api') { await ev(`localStorage.setItem('relis:settings:v1', JSON.stringify({ mode: 'api', apiUrl: 'http://127.0.0.1:18010' })); location.reload(); 'ok'`).catch(() => {}); await ff.sleep(2500); }
    await ev(lagJs);
    await scenario(`${mode}: état initial`, async () => ({ ...(await waitMarks(30000)) }));
    await scenario(`${mode}: collage 100k`, async () => {
      const text = frText(100000);
      await ev(lagJs);
      const t0 = Date.now();
      const ok = await setText(text);
      const st = await waitMarks(120000);
      return { execOk: ok, msJusquaStable: Date.now() - t0, ...st, lag: JSON.parse(await ev('JSON.stringify(__lag)')) };
    });
    await scenario(`${mode}: frappe 100 car. au milieu du texte 100k`, async () => {
      await ev(`(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(50000, 50000); })()`);
      const before = await ev(`document.querySelector('textarea').value`);
      await ev(lagJs);
      const t0 = Date.now();
      await ff.typeText(' je suis aller a la plage avec mes amis hier soir et cetait vraiment tres bien franchement voila', { chunk: 20 });
      const typingMs = Date.now() - t0;
      const lag = JSON.parse(await ev('JSON.stringify(__lag)'));
      const after = await ev(`document.querySelector('textarea').value`);
      const st = await waitMarks(120000);
      return { typingMs, msParTouche: Math.round(typingMs / 98), lag, insertionCorrecte: after === before.slice(0, 50000) + ' je suis aller a la plage avec mes amis hier soir et cetait vraiment tres bien franchement voila' + before.slice(50000), ...st };
    });
    await scenario(`${mode}: 100001 caractères`, async () => {
      await setText(frText(100001));
      return { ...(await waitMarks(60000)) };
    });
    await scenario(`${mode}: frappe rapide 2000 car. dans éditeur vide`, async () => {
      await setText('');
      await ev(`document.querySelector('textarea').focus()`);
      await ev(lagJs);
      const text = Array.from({ length: 60 }, (_, i) => FR_SENTENCES[i % 25]).join(' ').slice(0, 2000);
      const t0 = Date.now();
      await ff.typeText(text, { chunk: 250 });
      const typingMs = Date.now() - t0;
      const value = await ev(`document.querySelector('textarea').value`);
      const st = await waitMarks(60000);
      return { typingMs, valueIdentique: value === text, lag: JSON.parse(await ev('JSON.stringify(__lag)')), ...st };
    });
  }
  await scenario('local: Tout corriger (pièges)', async () => {
    await ff.goto(URL0); await ev(lagJs);
    const text = "😀 Je suis aller a l'ecole 👨‍👩‍👧‍👦 , c'est une erreure !\nMalgré qu'il soit tard, on continue de de travailler.\nIl y a beaucoups de problèmes dans ce texte texte . Au jour d'aujourd'hui , on a monté en haut de la tour.";
    await setText(text);
    const st = await waitMarks(30000);
    const cta = await ev(`document.querySelector('.cta')?.textContent ?? null`);
    let after = null;
    if (cta && /Tout corriger/.test(cta)) { await ff.realClick(`document.querySelector('.cta')`); await ff.sleep(1500); after = await ev(`document.querySelector('textarea').value`); }
    const st2 = await waitMarks(30000);
    await ff.keyCombo('', 'z'); await ff.sleep(800);
    const undo = await ev(`document.querySelector('textarea').value`);
    return { avant: st, cta, apres: after, etatApres: st2, ctrlZ: undo, ctrlZRestaure: undo === text };
  });
} finally {
  writeFileSync('results-web.json', JSON.stringify(results, null, 1));
  writeFileSync('results-web-console.json', JSON.stringify(ff.consoleLog, null, 1));
  await ff.stop();
}
