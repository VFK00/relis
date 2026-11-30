#!/usr/bin/env node
/**
 * Test de l'extension dans Firefox en une commande :
 *  1. sert la page de test des champs complexes sur http://localhost:8000 ;
 *  2. lance Firefox (profil temporaire neuf) avec l'extension déjà chargée via `web-ext run`,
 *     ouvert sur cette page. Les modifications de dist/ sont rechargées automatiquement.
 * Options : --firefox=/chemin/vers/firefox (ou « nightly », « deved »), --no-page (ne sert pas la page),
 *           --headless (sans fenêtre, pour un essai automatique), --verbose (journal détaillé de web-ext).
 *
 * Firefox en Snap (Ubuntu) : il ne peut pas lire un profil créé dans /tmp, ce qui donne
 * « Error: connect ECONNREFUSED 127.0.0.1:… ». Le profil temporaire est alors créé dans
 * ~/snap/firefox/common/tmp (accessible au Snap) via TMPDIR.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'apps/firefox-extension/dist');
const pages = path.join(root, 'apps/firefox-extension/test-pages');
const args = process.argv.slice(2);
const firefox = args.find((a) => a.startsWith('--firefox='))?.slice('--firefox='.length);
const servePage = !args.includes('--no-page');
const headless = args.includes('--headless');
const verbose = args.includes('--verbose');

/** Firefox installé en Snap ? (paquet par défaut d'Ubuntu depuis la 22.04) */
function isSnapFirefox() {
  if (firefox && !firefox.includes('snap')) return false;
  if (existsSync('/snap/bin/firefox')) return true;
  try {
    return readFileSync('/usr/bin/firefox', 'utf8').slice(0, 4000).includes('snap');
  } catch {
    return false;
  }
}

const env = { ...process.env };
if (process.platform === 'linux' && isSnapFirefox()) {
  const tmp = path.join(os.homedir(), 'snap', 'firefox', 'common', 'tmp');
  mkdirSync(tmp, { recursive: true });
  env.TMPDIR = tmp;
  console.log(`Firefox Snap détecté : profil temporaire dans ${tmp}`);
}
if (headless) env.MOZ_HEADLESS = '1';
const PORT = 8000;

if (!existsSync(path.join(dist, 'manifest.json'))) {
  console.error('Extension non construite : lancez d’abord « npm run build:extension ».');
  process.exit(1);
}

let server = null;
if (servePage) {
  server = createServer(async (req, res) => {
    const name = path.basename(decodeURIComponent((req.url ?? '/').split('?')[0])) || 'champs-complexes.html';
    try {
      const body = await readFile(path.join(pages, name));
      res.writeHead(200, { 'Content-Type': name.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8' });
      res.end(body);
    } catch {
      res.writeHead(404).end('Introuvable');
    }
  });
  server.listen(PORT, '127.0.0.1', () => console.log(`Page de test : http://localhost:${PORT}/champs-complexes.html`));
}

if (args.includes('--page-only')) {
  if (!server) process.exit(0);
  console.log('Page de test servie seule (Ctrl+C pour arrêter). Chargez l’extension via about:debugging.');
} else {
  launch();
}

function launch() {
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const webExtArgs = ['--yes', 'web-ext@8', 'run', '--source-dir', dist, '--browser-console'];
if (servePage) webExtArgs.push('--start-url', `http://localhost:${PORT}/champs-complexes.html`);
if (firefox) webExtArgs.push('--firefox', firefox);
if (verbose) webExtArgs.push('--verbose');
console.log('Lancement de Firefox avec l’extension Relis (Ctrl+C pour tout arrêter)…');
const child = spawn(npx, webExtArgs, { stdio: 'inherit', env });
const stop = () => {
  server?.close();
  child.kill('SIGTERM');
};
child.on('exit', (code) => {
  server?.close();
  if (code) {
    console.error(`
Firefox n'a pas pu être lancé automatiquement (code ${code}).
Méthode manuelle : ouvrez about:debugging dans Firefox → « Ce Firefox » →
« Charger un module complémentaire temporaire… » → ${path.join(dist, 'manifest.json')}
Page de test : node scripts/firefox.mjs --page-only, puis http://localhost:${PORT}/champs-complexes.html
Diagnostic : npm run firefox -- --verbose`);
  }
  process.exit(code ?? 0);
});
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
}
