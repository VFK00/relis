import { run } from './engine-driver.mjs';
import { writeFileSync } from 'node:fs';
const cases = [];
const rndWord = (n) => Array.from({ length: n }, (_, i) => 'abcdefghijklmnopqrstuvwxyz'[(i * 7919 + 13) % 26]).join('');
for (const n of [20, 40, 60, 100, 200, 400, 800, 1600]) {
  cases.push({ name: `a×${n}`, text: 'Le ' + 'a'.repeat(n) + ' est long.' });
  cases.push({ name: `aléatoire×${n}`, text: 'Le ' + rndWord(n) + ' est long.' });
  cases.push({ name: `aléatoire×${n} sans TYPOS`, text: 'Le ' + rndWord(n) + ' est long.', opts: { disabledCategories: ['TYPOS'] } });
  cases.push({ name: `CJK×${n}`, text: '你好世界'.repeat(n / 4) });
  cases.push({ name: `e+U+0301×${n}`, text: 'é'.repeat(n / 2) });
  cases.push({ name: `l'×${n / 2}`, text: "l'".repeat(n / 2) + 'arbre' });
  cases.push({ name: `a.×${n} (tokenizer)`, text: 'a.'.repeat(n * 10), opts: { disabledCategories: ['TYPOS'] } });
  cases.push({ name: `motcollé ${n}`, text: 'Je ' + 'mangeunepomme'.repeat(Math.ceil(n / 13)).slice(0, n) + '.' });
}
cases.push({ name: 'base64 réaliste 300 car.', text: 'Voici la clé : ' + Buffer.from(rndWord(225)).toString('base64') + ' à conserver.' });
cases.push({ name: 'hash sha256 64 car.', text: 'Le commit 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08 est déployé.' });
cases.push({ name: 'mot allemand composé de 63 lettres (de-DE)', text: 'Das Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz wurde aufgehoben.', language: 'de-DE' });
cases.push({ name: 'japonais 200 caractères', text: 'これは日本語のテキストです。'.repeat(15) });
cases.push({ name: 'chinois paragraphe 300 car. avec ponctuation', text: '我们今天去公园散步，天气非常好。'.repeat(19) });
for (const c of cases) c.language ??= 'fr-FR';
const res = await run(cases, { timeoutMs: 15000 });
writeFileSync('results-longword.json', JSON.stringify(res, null, 1));
for (const r of res) console.log(r.name.padEnd(46), r.ok ? `${String(r.ms).padStart(9)} ms  n=${r.n}` : r.timeout ? `TIMEOUT >${r.timeoutMs}ms` : 'ERR ' + r.error);
