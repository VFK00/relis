#!/usr/bin/env node
/**
 * Vérification automatique dans un VRAI Firefox (sans fenêtre) via WebDriver BiDi, intégré à
 * Firefox : installe l'extension (temporairement), ouvre la page de test, clique dans des champs
 * et vérifie que Relis a dessiné ses soulignements et pastilles.
 *
 *   npm run test:firefox            (après npm run build:extension)
 *   node scripts/firefox-check.mjs --show   (avec fenêtre)
 *   node scripts/firefox-check.mjs --screens <dossier>   (enregistre des captures des champs)
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'apps/firefox-extension/dist');
const pages = path.join(root, 'apps/firefox-extension/test-pages');
const show = process.argv.includes('--show');
const firefoxBin = process.env.FIREFOX_BIN || (process.platform === 'darwin' ? '/Applications/Firefox.app/Contents/MacOS/firefox' : 'firefox');
const PAGE_PORT = 8765;
const EXT_UUID = '7e1a5c3b-2f4d-4e6a-9b8c-0d1e2f3a4b5c';
const FAKE_OLLAMA_PORT = 11498;
const BIDI_PORT = 9333 + Math.floor(Math.random() * 500);

if (!existsSync(path.join(dist, 'manifest.json'))) {
  console.error('Construisez d’abord l’extension : npm run build:extension');
  process.exit(1);
}

// Profil neuf, dans un dossier lisible par Firefox Snap.
const snapTmp = path.join(os.homedir(), 'snap', 'firefox', 'common', 'tmp');
const base = process.platform === 'linux' && existsSync(path.join(os.homedir(), 'snap', 'firefox')) ? (mkdirSync(snapTmp, { recursive: true }), snapTmp) : os.tmpdir();
const profile = mkdtempSync(path.join(base, 'relis-check-'));
writeFileSync(
  path.join(profile, 'user.js'),
  [
    'user_pref("browser.shell.checkDefaultBrowser", false);',
    'user_pref("browser.startup.homepage_override.mstone", "ignore");',
    'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
    'user_pref("app.normandy.enabled", false);',
    // Adresse fixe de l'extension, pour ouvrir l'éditeur embarqué directement.
    `user_pref("extensions.webextensions.uuids", ${JSON.stringify(JSON.stringify({ 'relis-correcteur@relis.local': EXT_UUID }))});`,
    ...(process.env.RELIS_GRANT ? ['user_pref("extensions.originControls.grantByDefault", true);'] : []),
  ].join('\n'),
);

const server = createServer((req, res) => {
  const name = path.basename((req.url ?? '/').split('?')[0]) || 'champs-complexes.html';
  let body;
  try {
    body = readFileSync(path.join(pages, name));
  } catch {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(body);
}).listen(PAGE_PORT, '127.0.0.1');

const firefox = spawn(firefoxBin, ['--remote-debugging-port', String(BIDI_PORT), '--profile', profile, '--no-remote', ...(show ? [] : ['--headless']), 'about:blank'], {
  stdio: ['ignore', 'ignore', 'pipe'],
  // Accès « système » : nécessaire pour inspecter la page de l'éditeur embarqué (moz-extension://).
  env: { ...process.env, MOZ_HEADLESS: show ? '' : '1', MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
});
let stderr = '';
firefox.stderr.on('data', (c) => (stderr += c));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
let nextId = 1;
const pending = new Map();
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
}

async function connect() {
  for (let i = 0; i < 60; i++) {
    try {
      ws = new WebSocket(`ws://127.0.0.1:${BIDI_PORT}/session`);
      await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
      });
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.method === 'log.entryAdded' && process.env.RELIS_DEBUG) console.log('  [console]', msg.params.level, msg.params.text);
        if (msg.id && pending.has(msg.id)) {
          const p = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.type === 'error') p.reject(new Error(`${p.method}: ${msg.error} ${msg.message}`));
          else p.resolve(msg.result);
        }
      };
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error(`Impossible de joindre Firefox (BiDi). ${stderr.slice(-500)}`);
}

let context;
async function evaluate(expression) {
  const result = await send('script.evaluate', { expression, target: { context }, awaitPromise: true });
  if (result.type === 'exception') throw new Error(result.exceptionDetails?.text ?? 'exception');
  return result.result?.value;
}

/** Vrai clic souris (événements de confiance) au centre d'un élément désigné par une expression JS. */
async function realClick(expression) {
  const result = await send('script.evaluate', { expression: `(() => { const el = ${expression}; el.scrollIntoView({ block: 'center' }); return el; })()`, target: { context }, awaitPromise: false, resultOwnership: 'root' });
  const sharedId = result.result?.sharedId;
  if (!sharedId) throw new Error(`élément introuvable : ${expression}`);
  await send('input.performActions', {
    context,
    actions: [
      {
        type: 'pointer',
        id: 'souris',
        parameters: { pointerType: 'mouse' },
        actions: [
          { type: 'pointerMove', x: 0, y: 0, origin: { type: 'element', element: { sharedId } } },
          { type: 'pointerDown', button: 0 },
          { type: 'pointerUp', button: 0 },
        ],
      },
    ],
  });
  await send('input.releaseActions', { context });
}

/** Vrai clic souris à des coordonnées de la fenêtre principale (sert pour les iframes). */
async function clickAt(x, y) {
  await send('input.performActions', {
    context,
    actions: [{ type: 'pointer', id: 'souris', parameters: { pointerType: 'mouse' }, actions: [
      { type: 'pointerMove', x: Math.round(x), y: Math.round(y), origin: 'viewport' },
      { type: 'pointerDown', button: 0 },
      { type: 'pointerUp', button: 0 },
    ] }],
  });
  await send('input.releaseActions', { context });
}

const screensDir = (() => {
  const i = process.argv.indexOf('--screens');
  return i > 0 ? path.resolve(process.argv[i + 1]) : process.env.RELIS_SCREENS || null;
})();
/** Capture d'écran d'une zone (coordonnées fenêtre) si --screens <dossier> est passé. */
async function capture(name, box) {
  if (!screensDir || !box) return;
  mkdirSync(screensDir, { recursive: true });
  const pad = 12;
  const shot = await send('browsingContext.captureScreenshot', { context, clip: { type: 'box', x: Math.max(0, box.left - pad), y: Math.max(0, box.top - pad), width: box.width + 2 * pad, height: box.height + 2 * pad } });
  writeFileSync(path.join(screensDir, `${name}.png`), Buffer.from(shot.data, 'base64'));
}

const results = [];
function expect(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` - ${detail}` : ''}`);
}

async function main() {
  await connect();
  const session = await send('session.new', { capabilities: {} });
  await send('session.subscribe', { events: ['log.entryAdded'] });
  console.log(`Firefox ${session.capabilities.browserVersion} (${show ? 'avec fenêtre' : 'sans fenêtre'})`);
  const ext = await send('webExtension.install', { extensionData: { type: 'path', path: dist } });
  expect('Extension installée', Boolean(ext.extension), ext.extension);
  const tree = await send('browsingContext.getTree', {});
  context = tree.contexts[0].context;
  await send('browsingContext.navigate', { context, url: `http://localhost:${PAGE_PORT}/champs-complexes.html`, wait: 'complete' });
  await send('browsingContext.activate', { context }).catch(() => undefined);
  await sleep(1500);
  const marker = await evaluate(`document.documentElement.getAttribute('data-relis-ext')`);
  expect('Script injecté dans la page', marker === 'active', `état=${marker ?? 'non injecté'}`);

  const elementExpr = (selector, shadow) => (shadow ? `document.getElementById('shadow-host').shadowRoot.querySelector('${selector}')` : `document.querySelector('${selector}')`);
  const probe = (selector, shadow = false) => `(async () => {
    const el = ${elementExpr(selector, shadow)};
    await new Promise((r) => setTimeout(r, 1800));
    const badges = [...document.querySelectorAll('[data-relis="root"] .relis-badge')].filter((b) => b.style.display !== 'none');
    const r = el.getBoundingClientRect();
    const near = badges.find((b) => { const br = b.getBoundingClientRect(); return Math.abs(br.right - r.right) < 40 && Math.abs(br.bottom - r.bottom) < 40; });
    return JSON.stringify({ hasFocus: document.hasFocus(), root: Boolean(document.querySelector('[data-relis="root"]')), badge: near ? near.textContent : null, lines: document.querySelectorAll('.relis-underline').length });
  })()`;

  const cases = [
    ['1. Zone de texte', '#t1', false, 5],
    ['2. Champ sur une ligne', '#i1', false, 2],
    ['4. Éditeur riche', '.ce', false, 3],
    ['5. Champ façon React', '#react', false, 1],
    ['8. Shadow DOM', 'textarea', true, 1],
  ];
  for (const [name, selector, shadow, expected] of cases) {
    await realClick(elementExpr(selector, shadow));
    const state = JSON.parse(await evaluate(probe(selector, shadow)));
    expect(name, state.badge !== null && Number(state.badge) >= 1, `pastille=${state.badge ?? 'aucune'} (≥ ${expected} attendu selon le moteur), traits=${state.lines}, overlay=${state.root}, fenêtre active=${state.hasFocus}`);
    if (!state.root) break;
  }

  // Correction appliquée dans le champ façon React : vrais clics (champ → pastille → suggestion).
  await realClick(`document.getElementById('react')`);
  await sleep(1500);
  const badgeExpr = `[...document.querySelectorAll('.relis-badge')].find((b) => { const br = b.getBoundingClientRect(), r = document.getElementById('react').getBoundingClientRect(); return Math.abs(br.bottom - r.bottom) < 40 && b.style.display !== 'none'; })`;
  let applied;
  if (!(await evaluate(`Boolean(${badgeExpr})`))) applied = 'pas de pastille';
  else {
    await realClick(badgeExpr);
    await sleep(400);
    if (!(await evaluate(`Boolean(document.querySelector('.relis-popover .relis-btn-primary'))`))) applied = 'pas de bulle';
    else {
      await realClick(`document.querySelector('.relis-popover .relis-btn-primary')`);
      await sleep(700);
      applied = await evaluate(`document.getElementById('react').value + ' | état : ' + document.getElementById('react-state').textContent`);
    }
  }
  expect('Correction appliquée et vue par l’application', /faute.*état : .*faute/.test(applied), applied);

  await moreChecks();
}

/**
 * État d'un champ vu depuis la page : son cadre, la zone visible (coupée par les ancêtres qui
 * défilent), les traits Relis qui le touchent et la pastille la plus proche.
 */
const STATE_FN = `(el, clipEl) => {
  const box = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
  const f = el.getBoundingClientRect();
  const c = clipEl ? clipEl.getBoundingClientRect() : f;
  const lines = [...document.querySelectorAll('[data-relis="root"] .relis-underline')].map((u) => box(u.getBoundingClientRect()))
    .filter((u) => u.right > f.left - 3 && u.left < f.right + 3 && u.bottom > f.top - 3 && u.top < f.bottom + 3);
  const badges = [...document.querySelectorAll('[data-relis="root"] .relis-badge')].filter((b) => b.style.display !== 'none');
  const near = badges.find((b) => { const r = b.getBoundingClientRect(); return r.right > Math.max(f.left, c.left) && r.left < Math.min(f.right, c.right) + 10 && r.bottom > Math.max(f.top, c.top) && r.top < Math.min(f.bottom, c.bottom) + 10; });
  return JSON.stringify({ field: box(f), clip: box(c), lines, badge: near ? near.textContent : null });
}`;
async function fieldState(elExpr, clipExpr = 'null', ctx = context) {
  const result = await send('script.evaluate', { expression: `(${STATE_FN})(${elExpr}, ${clipExpr})`, target: { context: ctx }, awaitPromise: false });
  if (result.type === 'exception') throw new Error(result.exceptionDetails?.text ?? 'exception');
  return JSON.parse(result.result.value);
}
const inside = (u, r, tol = 1.5) => u.left >= r.left - tol && u.right <= r.right + tol && u.top >= r.top - tol && u.bottom <= r.bottom + tol;
const fmt = (s) => `pastille=${s.badge ?? 'aucune'}, traits=${s.lines.length}`;

async function moreChecks() {
  // 1b. Champ 1 : chaque trait est posé sous une ligne de texte entièrement visible
  // (régression : le trait d'une ligne à moitié cachée était rabattu sous la ligne du dessus).
  {
    const ta = `document.getElementById('t1')`;
    await evaluate(`${ta}.scrollTop = 0`);
    await realClick(ta);
    await sleep(1200);
    const s = await fieldState(ta);
    const g = JSON.parse(await evaluate(`(() => { const t = ${ta}, cs = getComputedStyle(t); return JSON.stringify({ top: parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop), lh: parseFloat(cs.lineHeight), client: t.clientHeight }); })()`));
    const offGrid = s.lines.map((u) => u.top + 2 - s.field.top - g.top).filter((y) => Math.abs(y / g.lh - Math.round(y / g.lh)) * g.lh > 1.5 || y > g.client);
    await capture('1-zone-de-texte', s.field);
    expect('1b. Traits du champ 1 alignés sur les lignes visibles', s.lines.length > 0 && offGrid.length === 0, `${fmt(s)}${offGrid.length ? `, trait(s) hors ligne à ${offGrid.map((y) => y.toFixed(0)).join(', ')} px` : ''}`);
  }

  // 6. Cadre qui défile : les traits suivent le texte et sont coupés au bord du cadre.
  {
    const ta = `document.querySelector('.scroller textarea')`, sc = `document.querySelector('.scroller')`;
    await evaluate(`${sc}.scrollTop = 0, ${sc}.scrollLeft = 0, ${sc}.scrollIntoView({ block: 'center' })`);
    await realClick(ta);
    await sleep(1800);
    const a = await fieldState(ta, sc);
    await capture('6-cadre-avant', a.clip);
    await evaluate(`${sc}.scrollTop += 30`);
    await sleep(400);
    const b = await fieldState(ta, sc);
    await capture('6-cadre-defile', b.clip);
    const moved = a.lines.length && b.lines.length ? b.lines[0].top - a.lines[0].top : NaN;
    const fieldMoved = b.field.top - a.field.top;
    await evaluate(`${sc}.scrollLeft = ${sc}.scrollWidth`);
    await sleep(400);
    const c = await fieldState(ta, sc);
    await capture('6-cadre-droite', c.clip);
    const clipOk = c.lines.every((u) => u.left >= c.clip.left - 1 && u.right <= c.clip.right + 1);
    expect('6. Cadre qui défile', a.lines.length > 0 && Math.abs(moved - fieldMoved) < 1.5 && clipOk,
      `${fmt(a)} ; défilement vertical : champ ${fieldMoved.toFixed(1)} px, trait ${Number(moved).toFixed(1)} px ; après défilement horizontal, ${c.lines.length} trait(s), tous dans le cadre : ${clipOk}`);
  }

  // 7. Champ agrandi par transform et champ avec zoom CSS.
  for (const [name, sel, shot] of [['7a. Champ agrandi (transform)', '.transformed textarea', '7a-transform'], ['7b. Champ avec zoom CSS', '.zoomed textarea', '7b-zoom']]) {
    const ta = `document.querySelector('${sel}')`;
    await realClick(ta);
    await sleep(1800);
    const s = await fieldState(ta);
    await capture(shot, s.field);
    const ok = s.lines.length > 0 && s.lines.every((u) => inside(u, s.field));
    expect(name, ok, `${fmt(s)}, traits dans le champ : ${s.lines.every((u) => inside(u, s.field))}`);
  }

  // 7c. Rapport de pixels modifié (simule l'écran d'un zoom navigateur ; Ctrl + lui-même n'est pas pilotable sans fenêtre).
  {
    await send('browsingContext.setViewport', { context, devicePixelRatio: 1.5 }).catch(() => undefined);
    await sleep(600);
    const ta = `document.getElementById('t1')`;
    await realClick(ta);
    await sleep(1200);
    const s = await fieldState(ta);
    await capture('7c-t1-dpr150', s.field);
    await send('browsingContext.setViewport', { context, devicePixelRatio: null }).catch(() => undefined);
    expect('7c. Zone de texte avec densité de pixels 1,5', s.lines.length > 0 && s.lines.every((u) => inside(u, s.field)), `${fmt(s)}`);
  }

  // 9. Iframes : le script tourne dans chaque cadre et dessine dans le document du cadre.
  {
    const tree = await send('browsingContext.getTree', { root: context });
    const children = tree.contexts[0].children ?? [];
    const frames = [['9a. Iframe (srcdoc)', 'frame-srcdoc', `document.querySelector('textarea')`], ['9b. Éditeur designMode dans une iframe', 'frame-design', `document.body.firstElementChild`]];
    for (const [name, id, innerExpr] of frames) {
      await evaluate(`document.getElementById('${id}').scrollIntoView({ block: 'center' })`);
      await sleep(200);
      const outer = JSON.parse(await evaluate(`JSON.stringify(document.getElementById('${id}').getBoundingClientRect())`));
      const src = await evaluate(`document.getElementById('${id}').src || 'about:srcdoc'`);
      let child = null;
      for (const ch of children) {
        const ok = await send('script.evaluate', { expression: `${innerExpr} && ${innerExpr}.textContent.includes(${JSON.stringify(id === 'frame-srcdoc' ? 'Dans une iframe' : 'designMode')})`, target: { context: ch.context }, awaitPromise: false }).catch(() => null);
        if (ok?.result?.value === true) child = ch.context;
      }
      if (!child) {
        expect(name, false, `cadre introuvable dans l'arbre BiDi (${src})`);
        continue;
      }
      const marker = (await send('script.evaluate', { expression: `document.documentElement.getAttribute('data-relis-ext')`, target: { context: child }, awaitPromise: false })).result?.value;
      const inner = JSON.parse((await send('script.evaluate', { expression: `JSON.stringify(${innerExpr}.getBoundingClientRect())`, target: { context: child }, awaitPromise: false })).result.value);
      await clickAt(outer.left + inner.left + Math.min(40, inner.width / 2), outer.top + inner.top + Math.min(15, inner.height / 2));
      await sleep(1800);
      const s = await fieldState(innerExpr, 'null', child);
      await capture(id, outer);
      expect(name, marker === 'active' && s.lines.length > 0 && s.badge !== null, `script dans le cadre : ${marker ?? 'non injecté'}, ${fmt(s)}`);
    }
  }

  // 10. Champ créé après le chargement (le bouton lui donne le focus lui-même).
  {
    await realClick(`document.getElementById('add')`);
    await sleep(1800);
    const ta = `document.querySelector('#dynamic textarea')`;
    const s = (await evaluate(`Boolean(${ta})`)) ? await fieldState(ta) : null;
    if (s) await capture('10-dynamique', s.field);
    expect('10. Champ créé après le chargement', Boolean(s && s.lines.length > 0 && s.badge !== null), s ? fmt(s) : 'champ non créé');
  }

  // 11. Champs exclus : rien ne doit apparaître.
  {
    const states = [];
    for (const sel of [`textarea[spellcheck=false]`, `textarea[data-relis=off]`]) {
      const ta = `document.querySelector('section[data-test="11"] ${sel}')`;
      await realClick(ta);
      await sleep(1500);
      states.push(await fieldState(ta));
    }
    expect('11. Champs exclus (spellcheck=false, data-relis=off)', states.every((s) => s.lines.length === 0 && s.badge === null), states.map(fmt).join(' / '));
  }

  // 12. Fenêtre flottante : le trait reste collé au texte quand la page défile.
  {
    const ta = `document.querySelector('.chat textarea')`;
    await evaluate(`window.scrollTo(0, 0)`);
    await realClick(ta);
    await sleep(1800);
    const a = await fieldState(ta);
    await capture('12-flottante-haut', a.field);
    await evaluate(`window.scrollTo(0, document.documentElement.scrollHeight)`);
    await sleep(500);
    const b = await fieldState(ta);
    await capture('12-flottante-bas', b.field);
    const rel = (s) => (s.lines[0] ? [s.lines[0].left - s.field.left, s.lines[0].top - s.field.top] : [NaN, NaN]);
    const [ax, ay] = rel(a), [bx, by] = rel(b);
    const drift = Math.hypot(bx - ax, by - ay);
    expect('12. Fenêtre flottante pendant le défilement', a.lines.length > 0 && b.lines.length === a.lines.length && drift < 1.5 && b.badge !== null,
      `${fmt(a)} ; après défilement : ${fmt(b)}, décalage du trait par rapport au champ ${drift.toFixed(1)} px`);
  }

  // « Ouvrir dans l'éditeur Relis » : un onglet de l'éditeur embarqué s'ouvre avec le texte du champ.
  {
    const ta = `document.getElementById('t1')`;
    const original = await evaluate(`${ta}.value`);
    await realClick(ta);
    await sleep(1500);
    const badge = `[...document.querySelectorAll('.relis-badge')].find((b) => { const br = b.getBoundingClientRect(), r = ${ta}.getBoundingClientRect(); return b.style.display !== 'none' && Math.abs(br.right - r.right) < 40 && Math.abs(br.bottom - r.bottom) < 40; })`;
    let detail = 'pas de pastille';
    let ok = false;
    if (await evaluate(`Boolean(${badge})`)) {
      await realClick(badge);
      await sleep(400);
      if (!(await evaluate(`Boolean(document.querySelector('.relis-open-editor'))`))) detail = 'pas de lien « Ouvrir dans l’éditeur »';
      else {
        await realClick(`document.querySelector('.relis-open-editor')`);
        let editor = null;
        for (let i = 0; i < 20 && !editor; i++) {
          await sleep(300);
          const tree = await send('browsingContext.getTree', { maxDepth: 0 });
          editor = tree.contexts.find((c) => /^moz-extension:.*\/editor\/index\.html/.test(c.url));
        }
        if (!editor) detail = 'aucun onglet de l’éditeur ouvert';
        else {
          await sleep(4000);
          const r = await send('script.evaluate', {
            expression: `JSON.stringify({ text: document.querySelector('textarea')?.value ?? null, alerts: document.querySelectorAll('mark.hl').length, score: document.querySelector('[aria-label="Vue d’ensemble"] .tabular-nums')?.textContent ?? null, fix: document.querySelector('.cta')?.textContent ?? null })`,
            target: { context: editor.context },
            awaitPromise: false,
          });
          const state = JSON.parse(r.result.value);
          if (screensDir) {
            await send('browsingContext.setViewport', { context: editor.context, viewport: { width: 1440, height: 950 } }).catch(() => undefined);
            await sleep(600);
            const shot = await send('browsingContext.captureScreenshot', { context: editor.context });
            writeFileSync(path.join(screensDir, 'editeur-embarque.png'), Buffer.from(shot.data, 'base64'));
          }
          await send('browsingContext.close', { context: editor.context }).catch(() => undefined);
          await send('browsingContext.activate', { context }).catch(() => undefined);
          ok = state.text === original && state.alerts > 0 && state.score !== null;
          detail = `texte transmis : ${state.text === original}, surlignages=${state.alerts}, note=${state.score}, bouton « ${state.fix} »`;
        }
      }
    }
    expect('Ouvrir dans l’éditeur Relis (éditeur embarqué)', ok, detail);
  }

  // Reformuler avec Ollama depuis l'éditeur embarqué. Ollama refuse (403) les origines hors de sa
  // liste, dont moz-extension:// : l'extension retire l'en-tête Origin de SES requêtes vers Ollama
  // local, et seulement des siennes. Faux Ollama qui applique la même règle que le vrai.
  {
    const seen = [];
    const allowed = (o) => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/.test(o);
    const fake = createServer((req, res) => {
      const origin = req.headers.origin;
      seen.push({ path: req.url, origin: origin ?? null });
      if (origin && !allowed(origin)) return res.writeHead(403).end();
      const cors = origin ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET,POST' } : {};
      if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
      if (req.url === '/api/tags') return res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify({ models: [{ name: 'qwen2.5:7b' }] }));
      req.resume();
      req.on('end', () => res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify({ message: { content: JSON.stringify({ variants: ['Si j’avais su, je serais venu.', 'Je serais venu si j’avais su.', 'Averti, je serais venu.'] }) } })));
    }).listen(FAKE_OLLAMA_PORT, '127.0.0.1');
    const tab = (await send('browsingContext.create', { type: 'tab' })).context;
    const inTab = async (expression) => (await send('script.evaluate', { expression, target: { context: tab }, awaitPromise: true })).result?.value;
    const editorUrl = `moz-extension://${EXT_UUID}/editor/index.html`;
    let detail = '';
    let ok = false;
    try {
      await send('browsingContext.navigate', { context: tab, url: editorUrl, wait: 'complete' });
      await inTab(`(() => { const s = JSON.parse(localStorage.getItem('relis:settings:v1') || '{}'); s.rephrase = { ...(s.rephrase || {}), provider: 'ollama', ollamaUrl: 'http://localhost:${FAKE_OLLAMA_PORT}' }; localStorage.setItem('relis:settings:v1', JSON.stringify(s)); return true; })()`);
      await send('browsingContext.navigate', { context: tab, url: editorUrl, wait: 'complete' });
      await sleep(1500);
      await inTab(`(() => { const t = document.querySelector('textarea'); t.focus(); t.select(); document.execCommand('insertText', false, "Si j'aurais su, je serais venu."); t.setSelectionRange(3, 3); [...document.querySelectorAll('[role=tab]')].find((b) => b.textContent.includes('Reformuler')).click(); return true; })()`);
      await sleep(500);
      await inTab(`[...document.querySelectorAll('button:not([role=tab])')].find((b) => b.textContent.trim() === 'Reformuler').click(), true`);
      let state = { variants: 0, error: null };
      for (let i = 0; i < 40 && !state.variants && !state.error; i++) {
        await sleep(250);
        state = JSON.parse(await inTab(`JSON.stringify({ variants: document.querySelectorAll('article').length, error: document.querySelector('.bg-spelling-soft p')?.textContent ?? null })`));
      }
      // Une page web ordinaire doit toujours envoyer son Origin : la protection d'Ollama reste entière.
      await evaluate(`fetch('http://localhost:${FAKE_OLLAMA_PORT}/api/tags').then(() => 1, () => 0)`);
      const chat = seen.find((r) => r.path === '/api/chat');
      const pageKeepsOrigin = seen.some((r) => r.origin === `http://localhost:${PAGE_PORT}`);
      ok = state.variants === 3 && chat?.origin === null && pageKeepsOrigin;
      detail = `propositions=${state.variants}${state.error ? `, erreur « ${state.error} »` : ''} ; Origin de l’extension vers Ollama : ${chat ? chat.origin ?? 'retiré' : 'aucune requête'} ; Origin d’une page web conservé : ${pageKeepsOrigin}`;
    } finally {
      await send('browsingContext.close', { context: tab }).catch(() => undefined);
      await send('browsingContext.activate', { context }).catch(() => undefined);
      fake.close();
    }
    expect('Reformuler avec Ollama depuis l’éditeur embarqué', ok, detail);
  }

  // Éditeur riche AVEC mise en forme (régression du stress test : espace avalée après </b>,
  // « Tout corriger » + « Annuler » qui détruisait le texte).
  {
    await evaluate(`(() => {
      const div = document.createElement('div');
      div.className = 'ce';
      div.id = 'rich-fmt';
      div.contentEditable = 'true';
      div.innerHTML = '<p>Je suis <b>aller</b> a la plage avec beaucoups de <i>chevals</i>, et <u>sa va</u> bien.</p><p>Une <b>erreure</b> ici, parmis d’autres.</p>';
      document.querySelector('main').append(div);
    })()`);
    const rich = `document.getElementById('rich-fmt')`;
    const originalHtml = await evaluate(`${rich}.innerHTML`);
    await realClick(rich);
    await sleep(1800);
    // 1. Correction unitaire sur le mot en gras : clic sur « aller », première suggestion.
    await realClick(`${rich}.querySelector('b')`);
    await sleep(500);
    let single = 'pas de bulle sur « aller »';
    if (await evaluate(`Boolean(document.querySelector('.relis-popover .relis-btn-primary'))`)) {
      await realClick(`document.querySelector('.relis-popover .relis-btn-primary')`);
      await sleep(600);
      single = await evaluate(`${rich}.innerHTML`);
    }
    const singleOk = /<b>allé<\/b> a la plage/.test(single);
    // 2. Tout corriger puis Annuler.
    await evaluate(`${rich}.innerHTML = ${JSON.stringify(originalHtml)}; ${rich}.dispatchEvent(new InputEvent('input', { bubbles: true }))`);
    await realClick(rich);
    await sleep(1800);
    const badge = `[...document.querySelectorAll('.relis-badge')].find((b) => { const br = b.getBoundingClientRect(), r = ${rich}.getBoundingClientRect(); return b.style.display !== 'none' && Math.abs(br.right - r.right) < 40 && Math.abs(br.bottom - r.bottom) < 40; })`;
    let fixedHtml = '';
    let restoredHtml = '';
    let label = null;
    if (await evaluate(`Boolean(${badge})`)) {
      await realClick(badge);
      await sleep(400);
      label = await evaluate(`document.querySelector('.relis-btn-all')?.textContent ?? null`);
      if (label) {
        await realClick(`document.querySelector('.relis-btn-all')`);
        await sleep(600);
        fixedHtml = await evaluate(`${rich}.innerHTML`);
        if (await evaluate(`Boolean(document.querySelector('.relis-toast .relis-btn-ghost'))`)) await realClick(`document.querySelector('.relis-toast .relis-btn-ghost')`);
        await sleep(600);
        restoredHtml = await evaluate(`${rich}.innerHTML`);
      }
    }
    const text = (html) => html.replace(/<[^>]+>/g, '');
    const fixedText = text(fixedHtml);
    // « Tout corriger » n'applique que les corrections sûres (« sa va » → « ça va ») ; les fautes de
    // frappe (« chevals », « beaucoups ») restent signalées, corrigées en un clic.
    const fixOk = Boolean(label) && /ça va/.test(fixedText) && /chevals/.test(fixedText) && /<i>|<u>|<b>/.test(fixedHtml);
    const undoOk = text(restoredHtml) === text(originalHtml);
    expect('Éditeur riche mis en forme : correction unitaire', singleOk, single.slice(0, 90));
    expect('Éditeur riche mis en forme : Tout corriger puis Annuler', fixOk && undoOk, `${label} → « ${fixedText.slice(0, 110)} » ; Annuler rend le texte d'origine : ${undoOk}`);
    await evaluate(`${rich}.remove()`);
  }

  // Texte trop long et valeur changée par la page sans événement (régressions du stress test).
  {
    await evaluate(`(() => {
      for (const [id, value] of [['big', 'Une fôte. '.repeat(2001)], ['cleared', 'Une fôte et une erreure ici.']]) {
        const t = document.createElement('textarea');
        t.id = id;
        t.value = value;
        document.querySelector('main').append(t);
      }
    })()`);
    const badgeOf = (id) => `(() => { const r = document.getElementById('${id}').getBoundingClientRect(); const b = [...document.querySelectorAll('.relis-badge')].find((b) => b.style.display !== 'none' && Math.abs(b.getBoundingClientRect().right - r.right) < 40 && Math.abs(b.getBoundingClientRect().bottom - r.bottom) < 40); return b ? b.textContent + '|' + b.title : null; })()`;
    await realClick(`document.getElementById('big')`);
    await sleep(1500);
    const big = await evaluate(badgeOf('big'));
    expect('Texte de plus de 20 000 caractères : signalé, pas « aucune erreur »', Boolean(big) && big.startsWith('…') && /trop long/.test(big), big ?? 'pas de pastille');
    await realClick(`document.getElementById('cleared')`);
    await sleep(1800);
    const before = await evaluate(badgeOf('cleared'));
    // Comme React après un envoi : setter natif, AUCUN événement input.
    await evaluate(`Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(document.getElementById('cleared'), '')`);
    await sleep(1500);
    const after = await evaluate(badgeOf('cleared'));
    expect('Champ vidé par la page : les anciennes alertes disparaissent', Boolean(before) && !/^\d/.test(after ?? ''), `avant : ${before ?? 'aucune'} ; après : ${after ?? 'aucune pastille'}`);
    await evaluate(`document.getElementById('big').remove(); document.getElementById('cleared').remove()`);
  }

  // Tout corriger puis Annuler, par vrais clics, dans le champ 1 (en dernier : il modifie le texte).
  {
    const ta = `document.getElementById('t1')`;
    const original = await evaluate(`${ta}.value`);
    await evaluate(`${ta}.scrollTop = 0`);
    await realClick(ta);
    await sleep(1500);
    const badge = `[...document.querySelectorAll('.relis-badge')].find((b) => { const br = b.getBoundingClientRect(), r = ${ta}.getBoundingClientRect(); return b.style.display !== 'none' && Math.abs(br.right - r.right) < 40 && Math.abs(br.bottom - r.bottom) < 40; })`;
    let detail = '';
    let ok = false;
    if (!(await evaluate(`Boolean(${badge})`))) detail = 'pas de pastille';
    else {
      await realClick(badge);
      await sleep(400);
      const label = await evaluate(`document.querySelector('.relis-btn-all')?.textContent ?? null`);
      if (!label) detail = 'pas de bouton « Tout corriger »';
      else {
        await realClick(`document.querySelector('.relis-btn-all')`);
        await sleep(500);
        const fixed = await evaluate(`${ta}.value`);
        const toast = await evaluate(`document.querySelector('.relis-toast')?.textContent ?? null`);
        await capture('tout-corriger', JSON.parse(await evaluate(`JSON.stringify(${ta}.getBoundingClientRect())`)));
        if (toast) await realClick(`document.querySelector('.relis-toast .relis-btn-ghost')`);
        await sleep(500);
        const restored = await evaluate(`${ta}.value`);
        // « Tout corriger » : corrections sûres seulement (« Sa va » → « Ça va ») ; « aller » (plusieurs
        // suggestions) et la faute de frappe « fôte » restent à corriger d'un clic.
        ok = /Ça va/.test(fixed) && /fôte/.test(fixed) && /suis aller/.test(fixed) && Boolean(toast) && restored === original;
        detail = `${label} → « ${fixed.slice(0, 70)}… » ; ${toast ?? 'pas de confirmation'} ; Annuler rend le texte d'origine : ${restored === original}`;
      }
    }
    expect('Tout corriger puis Annuler (champ 1)', ok, detail);
  }
}

let code = 0;
try {
  await main();
  code = results.every((r) => r.ok) ? 0 : 1;
} catch (error) {
  console.error('Échec :', error.message);
  code = 2;
} finally {
  // Firefox en paquet Snap refuse le signal (EACCES) : on lui demande d'abord de se fermer lui-même.
  firefox.on('error', () => {});
  try {
    await Promise.race([send('browser.close', {}), sleep(5000)]);
  } catch {}
  if (firefox.exitCode === null) firefox.kill('SIGTERM');
  server.close();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
  console.log(code === 0 ? '\nTout est bon dans Firefox.' : '\nAu moins une vérification a échoué.');
  process.exit(code);
}
