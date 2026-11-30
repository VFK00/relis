import * as ff from './ff.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { FR_SENTENCES } from './corpus.mjs';
const helpers = readFileSync(new URL('./ff-helpers.js', import.meta.url), 'utf8');
const results = {};
const only = process.argv.slice(2);
const want = (n) => !only.length || only.includes(n);
const ev = (x) => ff.evaluate(x);
const inject = () => ev(helpers);
const api = async (text) => { const r = await fetch('http://127.0.0.1:18010/v2/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, language: 'auto' }) }); const j = await r.json(); return j.matches.length; };
async function go(page) { await ff.goto(page); await inject(); }
async function scenario(name, fn) {
  if (!want(name)) return;
  const c0 = ff.consoleLog.length; const t0 = Date.now();
  try { results[name] = await fn(); } catch (e) { results[name] = { error: String(e.message ?? e) }; }
  results[name].console = ff.consoleLog.slice(c0).filter((l) => l.level !== 'debug').slice(0, 20);
  results[name].wallMs = Date.now() - t0; results[name].firefoxRssMB = ff.firefoxRssMB();
  console.log(`== ${name}`, JSON.stringify(results[name]).slice(0, 1500));
  writeFileSync('results-ff.json', JSON.stringify(results, null, 1));
}
const info = await ff.start();
console.log(info, 'rss', ff.firefoxRssMB());
try {
  await scenario('frappe-rapide-3000', async () => {
    await go('typing.html');
    await ff.realClick(`document.getElementById('t')`);
    const text = Array.from({ length: 60 }, (_, i) => FR_SENTENCES[i % 25]).join(' ').slice(0, 3000);
    await ev('__resetLag()');
    const t0 = Date.now();
    await ff.typeText(text, { chunk: 250 });
    const typingMs = Date.now() - t0;
    const value = await ev(`document.getElementById('t').value`);
    const lag = JSON.parse(await ev('JSON.stringify(__lag)'));
    const st = await ev(`__waitStable('#t', 30000)`);
    const expected = await api(value);
    return { typed: text.length, typingMs, keysPerSec: Math.round(text.length / (typingMs / 1000)), valueIdentique: value === text, valueLen: value.length, diffAt: value === text ? null : [...value].findIndex((c, i) => c !== [...text][i]), lagPendantFrappe: lag, etatFinal: st, attenduAPI: expected };
  });
  await scenario('frappe-input-1ligne-2000', async () => {
    await go('typing.html');
    await ff.realClick(`document.getElementById('i')`);
    const text = Array.from({ length: 60 }, (_, i) => FR_SENTENCES[(i * 7) % 25]).join(' ').slice(0, 2000);
    await ev('__resetLag()');
    const t0 = Date.now(); await ff.typeText(text, { chunk: 250 }); const typingMs = Date.now() - t0;
    const value = await ev(`document.getElementById('i').value`);
    const st = await ev(`__waitStable('#i', 30000)`);
    return { typingMs, valueIdentique: value === text, lag: JSON.parse(await ev('JSON.stringify(__lag)')), etatFinal: st, attenduAPI: await api(value) };
  });
  await scenario('frappe-dans-textarea-19k', async () => {
    await go('big.html');
    await ff.realClick(`document.getElementById('t19')`);
    const first = await ev(`__waitStable('#t19', 30000)`);
    await ev(`(() => { const t = document.getElementById('t19'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`);
    await ev('__resetLag()');
    const t0 = Date.now(); await ff.typeText(' Je suis aller a la plage avec mes amis hier soir.', { chunk: 10 }); const typingMs = Date.now() - t0;
    const lag = JSON.parse(await ev('JSON.stringify(__lag)'));
    const st = await ev(`__waitStable('#t19', 30000)`);
    // défilement interne
    await ev('__resetLag()');
    await ev(`(async () => { const t = document.getElementById('t19'); for (let i = 0; i < 60; i++) { t.scrollTop += 200; await new Promise(r => requestAnimationFrame(r)); } })()`);
    const lagScroll = JSON.parse(await ev('JSON.stringify(__lag)'));
    return { premierAffichage: first, attenduAPI: await api(await ev(`document.getElementById('t19').value`)), typingMs, lagFrappe: lag, apresFrappe: st, lagDefilement: lagScroll };
  });
  await scenario('textarea-100k', async () => {
    await go('big.html');
    await ff.realClick(`document.getElementById('t100')`);
    await ff.sleep(3000);
    const s100 = await ev(`JSON.stringify(__st('#t100'))`);
    await ff.realClick(`document.getElementById('t20001')`);
    await ff.sleep(3000);
    const s20001 = await ev(`JSON.stringify(__st('#t20001'))`);
    await ev('__resetLag()');
    await ff.realClick(`document.getElementById('t100')`);
    await ev(`(() => { const t = document.getElementById('t100'); t.setSelectionRange(50000, 50000); })()`);
    const t0 = Date.now(); await ff.typeText('abc def ghi', { chunk: 11 }); const typingMs = Date.now() - t0;
    return { etat100k: JSON.parse(s100), etat20001: JSON.parse(s20001), typingMs100k: typingMs, lag: JSON.parse(await ev('JSON.stringify(__lag)')) };
  });
  await scenario('500-champs', async () => {
    await go('many.html');
    const rss0 = ff.firefoxRssMB();
    await ev('__resetLag()');
    const t0 = Date.now();
    // focus de chaque champ (événement focusin réel via focus())
    const r = await ev(`(async () => { const els = [...document.querySelectorAll('textarea.m')]; for (const el of els) { el.focus(); await new Promise(r => setTimeout(r, 15)); } await new Promise(r => setTimeout(r, 8000)); const st = els.map(e => __st(e)); return JSON.stringify({ withBadge: st.filter(s => s.badge !== null).length, sumCount: st.reduce((a, s) => a + (s.count ?? 0), 0), busy: st.filter(s => /busy/.test(s.cls ?? '')).length, overlayNodes: document.querySelectorAll('[data-relis="root"] *').length, mirrors: document.querySelectorAll('.relis-mirror').length }); })()`);
    const focusMs = Date.now() - t0;
    const lagFocus = JSON.parse(await ev('JSON.stringify(__lag)'));
    await ev('__resetLag()');
    const t1 = Date.now();
    await ev(`(async () => { for (let i = 0; i < 100; i++) { window.scrollBy(0, 150); await new Promise(r => requestAnimationFrame(r)); } for (let i = 0; i < 100; i++) { window.scrollBy(0, -150); await new Promise(r => requestAnimationFrame(r)); } })()`);
    const scrollMs = Date.now() - t1;
    return { ...JSON.parse(r), focusMs, lagFocus, scroll200FramesMs: scrollMs, lagScroll: JSON.parse(await ev('JSON.stringify(__lag)')), rssAvantMB: rss0, rssApresMB: ff.firefoxRssMB() };
  });
  await scenario('creation-suppression-champs', async () => {
    await go('churn.html');
    const out = [];
    out.push({ iter: 0, ...JSON.parse(await ev('__count()')), rss: ff.firefoxRssMB() });
    let total = 0;
    for (const [n, wait, kind] of [[100, 450, 'textarea'], [100, 450, 'textarea'], [100, 450, 'ce'], [100, 450, 'input'], [1000, 0, 'textarea'], [1000, 5, 'textarea'], [1000, 0, 'ce']]) {
      const ms = await ev(`__churn(${n}, ${wait}, '${kind}')`);
      total += n;
      out.push({ iter: total, kind, wait, ms: Math.round(ms), ...JSON.parse(await ev('__count()')), rss: ff.firefoxRssMB() });
    }
    await ff.sleep(3000);
    out.push({ final: true, ...JSON.parse(await ev('__count()')), rss: ff.firefoxRssMB() });
    return { evolution: out };
  });
  await scenario('contenteditable-geant', async () => {
    await go('ce.html');
    await ev('__resetLag()');
    await ff.realClick(`document.getElementById('ce')`);
    const st = await ev(`__waitStable('#ce', 40000)`);
    const lagCheck = JSON.parse(await ev('JSON.stringify(__lag)'));
    const textLen = await ev(`document.getElementById('ce').innerText.length`);
    await ev(`(() => { const ce = document.getElementById('ce'); const r = document.createRange(); r.selectNodeContents(ce.lastElementChild); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()`);
    await ev('__resetLag()');
    const t0 = Date.now(); await ff.typeText(' et je suis aller a la plage.', { chunk: 5 }); const typingMs = Date.now() - t0;
    const lagType = JSON.parse(await ev('JSON.stringify(__lag)'));
    const st2 = await ev(`__waitStable('#ce', 40000)`);
    await ff.realClick(`document.getElementById('ce100')`);
    await ff.sleep(4000);
    const s100 = await ev(`JSON.stringify(__st('#ce100'))`);
    const len100 = await ev(`document.getElementById('ce100').innerText.length`);
    return { textLen, premierAffichage: st, lagPremiereVerif: lagCheck, typingMs29car: typingMs, lagFrappe: lagType, apresFrappe: st2, ce100: { len: len100, ...JSON.parse(s100) } };
  });
  await scenario('collage-massif', async () => {
    await go('typing.html');
    await ff.realClick(`document.getElementById('t')`);
    const big = Array.from({ length: 400 }, (_, i) => FR_SENTENCES[i % 25] + ` (${i})`).join(' ').slice(0, 19500);
    await ev('__resetLag()');
    const t0 = Date.now();
    const ok = await ev(`document.execCommand('insertText', false, ${JSON.stringify(big)})`);
    const st = await ev(`__waitStable('#t', 40000)`);
    const ms = Date.now() - t0;
    const lag = JSON.parse(await ev('JSON.stringify(__lag)'));
    // collage par-dessus (remplacement total) répété 10 fois très vite
    await ev('__resetLag()');
    for (let i = 0; i < 10; i++) await ev(`(() => { const t = document.getElementById('t'); t.select(); document.execCommand('insertText', false, ${JSON.stringify(big)}.replace('(1)', '(${i}x)')); })()`);
    const st2 = await ev(`__waitStable('#t', 40000)`);
    return { execCommandOk: ok, len: big.length, tempsJusquaPastilleStableMs: ms, etat: st, attenduAPI: await api(big), lag, apres10Collages: st2, lag10: JSON.parse(await ev('JSON.stringify(__lag)')) };
  });
  await scenario('valeur-programmatique-pendant-verif', async () => {
    await go('progr.html');
    await ff.realClick(`document.getElementById('p')`);
    await ff.typeText("Je suis aller a l'ecole. C'est une erreure.", { chunk: 100 });
    await ff.sleep(380); // la vérification part après 350 ms d'inactivité
    await ev(`document.getElementById('p').value = 'Bonjour à tous, ceci est un texte correct.'`);
    await ff.sleep(2500);
    const a = await ev(`JSON.stringify(__st('#p'))`);
    // Clic sur la pastille puis « Tout corriger » éventuel
    let apresToutCorriger = null, popover = null;
    if (await ev(`Boolean(__badgeOf('#p'))`)) {
      await ff.realClick(`__badgeOf('#p')`); await ff.sleep(400);
      popover = await ev(`document.querySelector('.relis-popover')?.innerText ?? null`);
      if (await ev(`Boolean(document.querySelector('.relis-btn-all'))`)) { await ff.realClick(`document.querySelector('.relis-btn-all')`); await ff.sleep(500); }
      else if (await ev(`Boolean(document.querySelector('.relis-popover .relis-btn-primary'))`)) { await ff.realClick(`document.querySelector('.relis-popover .relis-btn-primary')`); await ff.sleep(500); }
      apresToutCorriger = await ev(`document.getElementById('p').value`);
    }
    await ff.sleep(2000);
    const b = await ev(`JSON.stringify(__st('#p'))`);
    // même chose : la valeur change SANS focus perdu, puis on tape un caractère
    await ev(`document.getElementById('p').value = "Il faut que tu fais attention a ce que tu dis, c'est une erreure."`);
    await ff.sleep(1500);
    const c = await ev(`JSON.stringify(__st('#p'))`);
    // contenteditable modifié par script
    await ff.realClick(`document.getElementById('pce')`);
    await ff.typeText(" Je suis aller a l'ecole.", { chunk: 50 });
    await ff.sleep(380);
    await ev(`document.getElementById('pce').innerHTML = '<p>Texte remplacé par <b>script</b> et correct.</p>'`);
    await ff.sleep(2500);
    const d = await ev(`JSON.stringify(__st('#pce'))`);
    return { apresChangementProgrammatique: JSON.parse(a), popover, valeurApresClicCorrection: apresToutCorriger, ensuite: JSON.parse(b), autreTexte: JSON.parse(c), attenduAutreTexte: await api("Il faut que tu fais attention a ce que tu dis, c'est une erreure."), ceRemplace: JSON.parse(d) };
  });
  await scenario('tout-corriger-pieges', async () => {
    await go('traps.html');
    const traps = JSON.parse(await ev('JSON.stringify(__traps)'));
    const out = {};
    for (const k of Object.keys(traps)) {
      const sel = `#tr-${k}`;
      const original = await ev(`document.querySelector('${sel}').value`);
      await ff.realClick(`document.querySelector('${sel}')`);
      const st = await ev(`__waitStable('${sel}', 15000)`);
      const row = { original, etat: st };
      if (await ev(`Boolean(__badgeOf('${sel}'))`)) {
        await ff.realClick(`__badgeOf('${sel}')`); await ff.sleep(400);
        row.bouton = await ev(`document.querySelector('.relis-btn-all')?.textContent ?? null`);
        if (row.bouton) {
          await ff.realClick(`document.querySelector('.relis-btn-all')`); await ff.sleep(600);
          row.corrige = await ev(`document.querySelector('${sel}').value`);
          row.toast = await ev(`document.querySelector('.relis-toast')?.textContent ?? null`);
          if (row.toast) { await ff.realClick(`document.querySelector('.relis-toast .relis-btn-ghost')`); await ff.sleep(500); }
          row.apresAnnuler = await ev(`document.querySelector('${sel}').value`);
          row.annulerRestaure = row.apresAnnuler === original;
          await ff.sleep(1500);
          row.recheck = await ev(`JSON.stringify(__st('${sel}'))`);
        } else await ev(`document.body.click()`);
      }
      out[k] = row;
    }
    for (const id of ['ce-fmt', 'ce-plain']) {
      const sel = `#${id}`;
      const html0 = await ev(`document.querySelector('${sel}').innerHTML`);
      const text0 = await ev(`document.querySelector('${sel}').innerText`);
      await ff.realClick(`document.querySelector('${sel}')`);
      const st = await ev(`__waitStable('${sel}', 15000)`);
      const row = { html0, etat: st };
      if (await ev(`Boolean(__badgeOf('${sel}'))`)) {
        await ff.realClick(`__badgeOf('${sel}')`); await ff.sleep(400);
        row.liste = await ev(`[...document.querySelectorAll('.relis-popover .relis-item, .relis-popover li')].map(e => e.innerText.replace(/\\s+/g, ' ').slice(0, 80)).slice(0, 20)`);
        row.bouton = await ev(`document.querySelector('.relis-btn-all')?.textContent ?? null`);
        if (row.bouton) {
          await ff.realClick(`document.querySelector('.relis-btn-all')`); await ff.sleep(700);
          row.htmlCorrige = await ev(`document.querySelector('${sel}').innerHTML`);
          row.texteCorrige = await ev(`document.querySelector('${sel}').innerText`);
          row.toast = await ev(`document.querySelector('.relis-toast')?.textContent ?? null`);
          if (row.toast) { await ff.realClick(`document.querySelector('.relis-toast .relis-btn-ghost')`); await ff.sleep(600); }
          row.htmlApresAnnuler = await ev(`document.querySelector('${sel}').innerHTML`);
          row.texteApresAnnuler = await ev(`document.querySelector('${sel}').innerText`);
          row.annulerRestaureTexte = row.texteApresAnnuler === text0;
          row.annulerRestaureHTML = row.htmlApresAnnuler === html0;
          // Ctrl+Z après Tout corriger
        }
      }
      out[id] = row;
    }
    return out;
  });
} finally {
  writeFileSync('results-ff.json', JSON.stringify(results, null, 1));
  writeFileSync('results-ff-console.json', JSON.stringify(ff.consoleLog, null, 1));
  await ff.stop();
}
