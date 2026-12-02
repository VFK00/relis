import { Worker } from 'node:worker_threads';
// Mesure brute : N threads qui font chacun le même travail moteur, sans le pool.
const n = Number(process.argv[2] ?? 4);
const code = `
import { Engine } from '@relis/engine';
import { fileDictionaryProvider } from '@relis/engine/node';
import { parentPort, workerData } from 'node:worker_threads';
const e = new Engine({ dictionaries: fileDictionaryProvider() });
await e.warmUp('fr-FR');
let seed = workerData;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const letters = 'abcdefghijklmnopqrstuvwxyzéèàç';
const gib = (n) => { let t = ''; while (t.length < n) { let w = ''; for (let i = 0; i < 3 + Math.floor(rnd() * 10); i++) w += letters[Math.floor(rnd() * letters.length)]; t += w + ' '; } return t.slice(0, n); };
const t0 = performance.now();
for (let i = 0; i < 10; i++) await e.check({ text: gib(5000), language: 'fr-FR' });
parentPort.postMessage(Math.round(performance.now() - t0));
`;
const { writeFileSync } = await import('node:fs');
writeFileSync('stress/passe2/_w.mjs', code);
const t0 = performance.now();
const times = await Promise.all(Array.from({ length: n }, (_, i) => new Promise((res) => { const w = new Worker(new URL('./_w.mjs', import.meta.url), { workerData: i + 1, execArgv: ['--import', 'tsx'] }); w.on('message', (m) => { res(m); w.terminate(); }); w.on('error', (e) => res(String(e))); })));
console.log(n, 'threads', times, 'total', Math.round(performance.now() - t0));
