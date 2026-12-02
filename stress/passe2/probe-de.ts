import { createSpeller } from '../../packages/engine/src/index.ts';
import { readFileSync } from 'node:fs';
const sp = createSpeller(readFileSync('packages/engine/dictionaries/de.txt', 'utf8'), { base: 'de' });
for (const w of ['haus', 'Haus', 'berlin', 'Berlin', 'hauss', 'Hauss', 'schön', 'gross', 'tisch', 'auto', 'buch', 'Buch']) console.log(w, sp.isCorrect(w), sp.suggest(w, 3));
