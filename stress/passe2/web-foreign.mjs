// Éditeur web (moteur local, Firefox sans fenêtre) : coller 100 000 caractères de texte inconnu
// (néerlandais, mots inventés) puis taper. Avant la passe 2, le worker restait gelé des minutes.
import * as ff from '../ff.mjs';
import { writeFileSync } from 'node:fs';
import { frText } from '../corpus.mjs';
const URL0 = process.env.WEB_URL ?? 'http://127.0.0.1:18174/';
const ev = (x) => ff.evaluate(x);
const results = {};
const state = `JSON.stringify({ len: document.querySelector('textarea').value.length, marks: document.querySelectorAll('mark.hl').length, status: (document.querySelector('footer')?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 160) })`;
const lagJs = `window.__lag={max:0,samples:0,over50:0};if(!window.__lagT){let last=performance.now();window.__lagT=setInterval(()=>{const now=performance.now();const d=now-last-10;last=now;const L=window.__lag;L.samples++;if(d>L.max)L.max=Math.round(d);if(d>50)L.over50++;},10);} 'ok'`;
async function waitStable(timeout = 180000) {
  return ev(`(async () => { const t0 = performance.now(); let last = '', since = performance.now(); while (performance.now() - t0 < ${timeout}) { const k = JSON.parse(${state}); const key = k.marks + '|' + k.status; if (key !== last) { last = key; since = performance.now(); } else if (performance.now() - since > 1500 && !/vérif|analyse|checking|…/i.test(k.status)) return JSON.stringify({ ...k, ms: Math.round(since - t0) }); await new Promise(r => setTimeout(r, 50)); } return JSON.stringify({ ...JSON.parse(${state}), timeout: true }); })()`).then(JSON.parse);
}
const setText = (text) => ev(`(() => { const t = document.querySelector('textarea'); t.focus(); t.select(); return document.execCommand('insertText', false, ${JSON.stringify(text)}); })()`);
let seed = 3;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const gib = (n) => { let t = ''; while (t.length < n) { let w = ''; for (let i = 0; i < 3 + Math.floor(rnd() * 9); i++) w += 'abcdefghijklmnopqrstuvwxyzéè'[Math.floor(rnd() * 28)]; t += w + (rnd() < 0.08 ? '.\n' : ' '); } return t.slice(0, n); };
const dutchBase = 'Het is vandaag een mooie dag en de kinderen spelen buiten in de tuin terwijl hun ouders koffie drinken en praten over de vakantie die ze volgende maand gaan maken naar het zuiden van Frankrijk. ';
const dutch = (n) => { let t = ''; let k = 0; while (t.length < n) t += dutchBase.replace('maand', `maand ${k++}`) + (k % 4 === 0 ? '\n' : ''); return t.slice(0, n); };

const info = await ff.start({ noExtension: true });
console.log(info);
try {
  await ff.goto(URL0);
  await ev(`localStorage.setItem('relis:settings:v1', JSON.stringify({ mode: 'local', language: 'fr-FR' })); location.reload(); 'ok'`).catch(() => {});
  await ff.sleep(2500);
  for (const [name, text] of [['néerlandais 100k (fr-FR)', dutch(99000)], ['mots inventés 100k', gib(99000)], ['français réaliste 100k', frText(99000)]]) {
    await ev(lagJs);
    const t0 = Date.now();
    await setText(text);
    const pasted = await waitStable();
    const msPaste = Date.now() - t0;
    await ev(`(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(50000, 50000); })()`);
    await ev(lagJs);
    const t1 = Date.now();
    await ff.typeText(' je suis aller a la plage hier', { chunk: 5 });
    const typingMs = Date.now() - t1;
    const lag = JSON.parse(await ev('JSON.stringify(__lag)'));
    const t2 = Date.now();
    const after = await waitStable();
    results[name] = { collage_ms: msPaste, marques: pasted.marks, statut: pasted.status, frappe_ms_par_touche: Math.round(typingMs / 30), gel_max_ms: lag.max, apres_frappe_stable_ms: Date.now() - t2, timeout: Boolean(pasted.timeout || after.timeout), rss: ff.firefoxRssMB() };
    console.log(name, JSON.stringify(results[name]));
  }
} finally {
  writeFileSync('stress/passe2/results-web-foreign.json', JSON.stringify(results, null, 1));
  await ff.stop();
}
