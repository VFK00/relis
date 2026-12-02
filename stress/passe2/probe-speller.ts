import { createSpeller } from '../../packages/engine/src/index.ts';
import { readFileSync } from 'node:fs';
const src = readFileSync('packages/engine/dictionaries/fr.txt', 'utf8');
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const letters = 'abcdefghijklmnopqrstuvwxyzéèàç';
const word = (n: number) => { let s = ''; for (let i = 0; i < n; i++) s += letters[Math.floor(rnd() * letters.length)]; return s; };
for (const budget of [25, 0]) {
  const sp = createSpeller(src, { base: 'fr', distance2Lookups: budget ? 60000 : 1 });
  for (const n of [4, 8, 14, 20, 30]) {
    const words = Array.from({ length: 100 }, () => word(n));
    const t0 = performance.now();
    for (const w of words) sp.suggestDetailed(w, 5);
    console.log('budget', budget, 'len', n, 'ms/word', ((performance.now() - t0) / 100).toFixed(2));
  }
  // vraies fautes : qualité
  const typos = ['erreure', 'beaucoups', 'chevals', 'filosofie', 'ecole', 'aujourdhui', 'developement', 'apeller', 'professionnel', 'acceuil', 'language', 'rapeller', 'connection', 'occurence', 'deffinition', 'parmis', 'bibliotèque', 'mangeais', 'gouvernemant', 'exemplle', 'helas', 'quelquefoi', 'enfaite', 'malgrès', 'sourir', 'dilemne', 'pronnoncer', 'inconnue', 'trés', 'éxagérer', 'nourir', 'courrir', 'enssemble', 'phylosophie', 'méssage', 'teléphone', 'ordinatuer', 'boujour', 'merçi', 'maintenent'];
  const t0 = performance.now();
  console.log(typos.map((w) => `${w}→${sp.suggest(w, 3).join('/')}`).join('  '));
  console.log('typos ms', (performance.now() - t0).toFixed(1));
}
