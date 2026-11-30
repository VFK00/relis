/**
 * Construit l'extension dans dist/ : bundles IIFE (esbuild), fichiers statiques et dictionnaires
 * compilés (moteur intégré). Charger ensuite dist/manifest.json dans about:debugging.
 */
import { build, context } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, 'dist');
const dictionaries = path.resolve(here, '../../packages/engine/dictionaries');
const watch = process.argv.includes('--watch');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(path.join(here, 'static'), dist, { recursive: true });

if (existsSync(dictionaries)) {
  mkdirSync(path.join(dist, 'dicts'), { recursive: true });
  for (const file of readdirSync(dictionaries)) {
    if (/\.(txt|json)$/.test(file)) copyFileSync(path.join(dictionaries, file), path.join(dist, 'dicts', file));
  }
} else {
  console.warn('[extension] Dictionnaires absents : lancez « npm run dicts » à la racine (moteur intégré sans orthographe).');
}

const options = {
  entryPoints: {
    background: path.join(here, 'src/background.ts'),
    'engine-worker': path.join(here, 'src/engine.worker.ts'),
    content: path.join(here, 'src/content/index.ts'),
    popup: path.join(here, 'src/popup.ts'),
    options: path.join(here, 'src/options.ts'),
  },
  outdir: dist,
  bundle: true,
  format: 'iife',
  target: ['firefox128'],
  platform: 'browser',
  charset: 'utf8',
  legalComments: 'none',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  logLevel: 'info',
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log('[extension] surveillance des fichiers…');
} else {
  await build(options);
  // Éditeur / tableau de bord (React) embarqué : dist/editor/index.html, ouvert depuis la fenêtre Relis.
  const web = path.resolve(here, '../web');
  const vite = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build', '--mode', 'extension', '--logLevel', 'warn'], { cwd: web, stdio: 'inherit' });
  if (vite.status !== 0) {
    console.error('[extension] échec de la construction de l’éditeur embarqué');
    process.exit(1);
  }
  console.log(`[extension] prête : ${path.relative(process.cwd(), dist)}/manifest.json`);
}
