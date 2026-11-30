import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const dictionaryDir = path.resolve(here, '../../packages/engine/dictionaries');

/**
 * Publie les dictionnaires compilés (packages/engine/dictionaries) sous `dicts/` :
 * le moteur local (Web Worker) les télécharge à la demande, une langue à la fois.
 */
function dictionaries(): Plugin {
  const files = () => (existsSync(dictionaryDir) ? readdirSync(dictionaryDir).filter((f) => /\.(txt|json)$/.test(f)) : []);
  return {
    name: 'relis-dictionaries',
    configureServer(server) {
      server.middlewares.use('/dicts', (req, res, next) => {
        const name = path.basename((req.url ?? '').split('?')[0] ?? '');
        if (!files().includes(name)) return next();
        res.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : 'text/plain; charset=utf-8');
        res.end(readFileSync(path.join(dictionaryDir, name)));
      });
    },
    writeBundle(options) {
      const outDir = options.dir ?? path.resolve(here, 'dist');
      const list = files();
      if (list.length === 0) {
        this.warn('Aucun dictionnaire compilé : lancez « npm run dicts » à la racine (le moteur local sera sans orthographe).');
        return;
      }
      mkdirSync(path.join(outDir, 'dicts'), { recursive: true });
      for (const file of list) copyFileSync(path.join(dictionaryDir, file), path.join(outDir, 'dicts', file));
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  // Mode « extension » : sortie dans l'extension Firefox, qui fournit déjà les dictionnaires (../dicts/).
  plugins: [react(), tailwindcss(), ...(mode === 'extension' ? [] : [dictionaries()])],
  worker: { format: 'es' },
  build: {
    // Sortie à la racine du monorepo (app/dist), servie telle quelle en statique.
    outDir: mode === 'extension' ? path.resolve(here, '../firefox-extension/dist/editor') : path.resolve(here, '../../dist'),
    emptyOutDir: true,
    target: 'es2022',
  },
  server: { port: 5173 },
  preview: { port: 5173 },
}));
