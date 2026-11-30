import { run } from './engine-driver.mjs';
import { writeFileSync } from 'node:fs';
const R = (s, n) => s.repeat(n);
const cap = (s) => s.slice(0, 100000);
const cases = [
  ['ponct !x50k', R('!', 50000)], ['ponct ?!x25k', R('?!', 25000)], ['points x50k', R('.', 50000)], ['virgules x50k', R(',', 50000)],
  ['… x50k', R('…', 50000)], ['« » imbriqués x25k', R('« ', 12500) + 'mot' + R(' »', 12500)], ['guillemets "x50k', R('"', 50000)],
  ['parenthèses ouvrantes x50k', R('(', 50000)], ['(( mot )) imbriqués', R('(', 20000) + 'mot' + R(')', 20000)],
  ['50k espaces entre 2 mots', 'Bonjour' + R(' ', 50000) + 'monde.'], ['50k espaces insécables', 'Bonjour' + R(' ', 50000) + 'monde.'],
  ['50k tabulations', 'Bonjour' + R('\t', 50000) + 'monde.'], ['50k sauts de ligne', 'Bonjour' + R('\n', 50000) + 'monde.'],
  ['50k \\r\\n', 'Bonjour' + R('\r\n', 25000) + 'monde.'], ['espace + ponct alternés', R(' !', 50000)], ['" , " x33k', R(' , ', 33000)],
  ['mot 10k lettres', 'Le ' + R('a', 10000) + ' est long.'], ['mot 100k lettres', R('a', 100000)], ['mot 10k lettres accentuées', R('é', 10000)],
  ['mot 10k aléatoire', Array.from({ length: 10000 }, (_, i) => 'abcdefghijklmnopqrstuvwxyz'[(i * 7919) % 26]).join('')],
  ['mot composé a-a-a 50k', R('a-', 49999) + 'a'], ["l'l'l' 33k", R("l'", 50000)], ["élisions l'l'arbre", R("l'", 1000) + 'arbre'],
  ['a.a.a. 50k (email ReDoS?)', R('a.', 50000)], ['a_a_ 50k', R('a_', 50000)], ['a+a+ 50k', R('a+', 50000)], ['a% 50k', R('a%', 50000)],
  ['mot. mot. 25k', R('mot.', 25000)], ['aaa@ x', R('a', 50000) + '@'], ['x@a.a.a.a 50k', 'x@' + R('a.', 49990) + '1'],
  ['@@@@ 50k', R('@', 50000)], ['# mentions 50k', R('#a ', 33000)], ['url www. + 50k points', 'www.' + R('.', 50000)],
  ['url http://a 100k', 'http://' + R('a', 99000)], ['urls www.www.', R('www.', 25000)], ['nombres 1.1.1 50k', R('1.', 50000)],
  ['nombres 1,1,1 50k', R('1,', 50000)], ['1 1 1 50k', R('1 ', 50000)], ['chiffres 100k', R('9', 100000)],
  ['le le le 33k', R('le ', 33000)], ['Je Je Je', R('Je ', 33000)], ['phrase sans ponct 100k', cap(R('le chat mange la souris et ', 4000))],
  ['10k phrases courtes "A. "', R('A. ', 33000)], ['abrév M. M. M.', R('M. ', 33000)], ['etc. etc.', R('etc. ', 20000)],
  ['?!?! espacé', R('Quoi ?! ', 12000)], ['tirets — – -', R('— – - ', 16000)], ['apostrophes mixtes', R("l’'", 33000)],
  ['emojis 25k', R('😀', 25000)], ['ZWJ famille x5k', R('👨‍👩‍👧‍👦', 5000)], ['combinants e\\u0301 x50k', R('é', 50000)],
  ['Zalgo', R('a' + R('̀', 50), 1500)], ['nuls \\0 x50k', R('\u0000', 50000)], ['surrogates hauts isolés x50k', R('\ud83d', 50000)],
  ['surrogates bas isolés x50k', R('\ude00', 50000)], ['mélange isolés + mots', R('mot\ud83d \ude00erreure ', 8000)],
  ['BOM + FEFF x50k', R('﻿', 50000)], ['RTL arabe 50k', cap(R('مرحبا بالعالم ', 8000))], ['CJK 50k', R('你好世界', 12500)],
  ['contrôles bidi', R('‮ erreure ‬ ', 6000)], ['ponct grecque', R(';;', 50000)], ['NBSP fines ; ;', R('mot ; ', 20000)],
];
const timed = cases.map(([name, text]) => ({ name, text, language: 'fr-FR' }));
const res = await run(timed, { timeoutMs: 20000 });
writeFileSync('results-patho.json', JSON.stringify(res, null, 1));
for (const r of res) console.log(r.name.padEnd(36), r.ok ? `${String(r.ms).padStart(8)} ms  n=${r.n} pb=${r.problemCount} heapΔ=${r.heapDeltaMB}MB` : r.timeout ? `TIMEOUT >${r.timeoutMs}ms` : 'ERR ' + r.error);
