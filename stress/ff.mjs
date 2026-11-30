// Petit pilote WebDriver BiDi pour un Firefox jetable (profil dans ~/snap/firefox/common/tmp).
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const PAGE_PORT = Number(process.env.PAGE_PORT ?? 18080);
const BIDI_PORT = Number(process.env.BIDI_PORT ?? 18333);
export const consoleLog = [];
let ws, nextId = 1, firefox, server, profile;
const pending = new Map();
export let context;
export function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
}
export async function start({ extensionPath = path.join(here, 'ext-dist'), prefs = [], noExtension = false } = {}) {
  server = createServer((req, res) => {
    const name = path.basename((req.url ?? '/').split('?')[0]) || 'index.html';
    let body; try { body = readFileSync(path.join(here, 'pages', name)); } catch { res.writeHead(404).end(); return; } res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(body);
  }).listen(PAGE_PORT, '127.0.0.1');
  const base = path.join(os.homedir(), 'snap', 'firefox', 'common', 'tmp');
  mkdirSync(base, { recursive: true });
  profile = mkdtempSync(path.join(base, 'relis-stress-'));
  writeFileSync(path.join(profile, 'user.js'), ['user_pref("browser.shell.checkDefaultBrowser", false);', 'user_pref("datareporting.policy.dataSubmissionEnabled", false);', 'user_pref("app.normandy.enabled", false);', 'user_pref("browser.startup.homepage_override.mstone", "ignore");', ...prefs].join('\n'));
  firefox = spawn('firefox', ['--remote-debugging-port', String(BIDI_PORT), '--profile', profile, '--no-remote', '--headless', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, MOZ_HEADLESS: '1', MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } });
  writeFileSync(path.join(here, 'firefox.pid'), String(firefox.pid));
  let stderr = ''; firefox.stderr.on('data', (c) => (stderr += c));
  for (let i = 0; i < 60; i++) {
    try {
      ws = new WebSocket(`ws://127.0.0.1:${BIDI_PORT}/session`);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
      break;
    } catch { ws = null; await sleep(500); }
  }
  if (!ws) throw new Error('BiDi injoignable ' + stderr.slice(-400));
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'log.entryAdded') consoleLog.push({ t: Date.now(), level: msg.params.level, text: msg.params.text, source: msg.params.source?.realm, stack: msg.params.stackTrace?.callFrames?.[0]?.url });
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); if (msg.type === 'error') p.reject(new Error(`${p.method}: ${msg.error} ${msg.message}`)); else p.resolve(msg.result); }
  };
  const session = await send('session.new', { capabilities: {} });
  await send('session.subscribe', { events: ['log.entryAdded'] });
  const ext = noExtension ? { extension: null } : await send('webExtension.install', { extensionData: { type: 'path', path: extensionPath } });
  const tree = await send('browsingContext.getTree', {});
  context = tree.contexts[0].context;
  return { version: session.capabilities.browserVersion, ext: ext.extension, pid: firefox.pid };
}
export async function goto(name) {
  await send('browsingContext.navigate', { context, url: /^https?:/.test(name) ? name : `http://localhost:${PAGE_PORT}/${name}`, wait: 'complete' });
  await send('browsingContext.activate', { context }).catch(() => undefined);
  await sleep(800);
}
export async function evaluate(expression, ctx = context) {
  const result = await send('script.evaluate', { expression, target: { context: ctx }, awaitPromise: true });
  if (result.type === 'exception') throw new Error('JS: ' + (result.exceptionDetails?.text ?? 'exception'));
  return result.result?.value;
}
export async function elementRef(expression) {
  const result = await send('script.evaluate', { expression: `(() => { const el = ${expression}; el.scrollIntoView({ block: 'center' }); return el; })()`, target: { context }, awaitPromise: false, resultOwnership: 'root' });
  const sharedId = result.result?.sharedId;
  if (!sharedId) throw new Error(`élément introuvable : ${expression}`);
  return sharedId;
}
export async function realClick(expression) {
  const sharedId = await elementRef(expression);
  await send('input.performActions', { context, actions: [{ type: 'pointer', id: 'souris', parameters: { pointerType: 'mouse' }, actions: [
    { type: 'pointerMove', x: 0, y: 0, origin: { type: 'element', element: { sharedId } } }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] });
  await send('input.releaseActions', { context });
}
/** Frappe réelle (événements de confiance), par paquets. */
export async function typeText(text, { chunk = 200, pauseMs = 0 } = {}) {
  const chars = [...text];
  for (let i = 0; i < chars.length; i += chunk) {
    const actions = [];
    for (const ch of chars.slice(i, i + chunk)) {
      const v = ch === '\n' ? '' : ch;
      actions.push({ type: 'keyDown', value: v }, { type: 'keyUp', value: v });
      if (pauseMs) actions.push({ type: 'pause', duration: pauseMs });
    }
    await send('input.performActions', { context, actions: [{ type: 'key', id: 'clavier', actions }] });
  }
  await send('input.releaseActions', { context });
}
export async function keyCombo(mod, key) {
  await send('input.performActions', { context, actions: [{ type: 'key', id: 'clavier', actions: [{ type: 'keyDown', value: mod }, { type: 'keyDown', value: key }, { type: 'keyUp', value: key }, { type: 'keyUp', value: mod }] }] });
  await send('input.releaseActions', { context });
}
/** RSS total (Mo) de MON Firefox et de ses descendants. */
export function firefoxRssMB() {
  try {
    const out = execSync(`ps -eo pid=,ppid=,rss=`).toString().trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
    const kids = new Map(); for (const [pid, ppid] of out) { if (!kids.has(ppid)) kids.set(ppid, []); kids.get(ppid).push(pid); }
    const rss = new Map(out.map(([pid, , r]) => [pid, r]));
    let total = 0; const stack = [firefox.pid];
    while (stack.length) { const p = stack.pop(); total += rss.get(p) ?? 0; stack.push(...(kids.get(p) ?? [])); }
    return Math.round(total / 1024);
  } catch { return NaN; }
}
export async function stop() {
  try { await send('session.end', {}); } catch {}
  try { firefox.kill('SIGTERM'); } catch {}
  server?.close();
  await sleep(1500);
  try { process.kill(firefox.pid, 0); firefox.kill('SIGKILL'); } catch {}
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
