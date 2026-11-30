// Dictionnaire personnel : croissance mémoire sans limite + coût d'un /v2/check pour un gros dictionnaire.
import http from 'node:http';
import { execSync } from 'node:child_process';
const PID = process.env.APIPID;
const rss = () => Math.round(Number(execSync(`ps -o rss= -p ${PID}`).toString()) / 1024);
const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });
const post = (path, body) => new Promise((res) => { const b = new URLSearchParams(body).toString(); const r = http.request({ host: '127.0.0.1', port: 18010, path, method: 'POST', agent, headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(b) } }, (s) => { let d = ''; s.on('data', (c) => (d += c)); s.on('end', () => res({ status: s.statusCode, d })); }); r.end(b); });
console.log('rss départ', rss());
let t0 = Date.now();
for (let i = 0; i < 50000; i += 500) await Promise.all(Array.from({ length: 500 }, (_, k) => post('/v2/words/add', { username: 'gros', word: 'mot' + (i + k) + 'x'.repeat(90) })));
console.log('50 000 mots (100 car.) pour un utilisateur :', Date.now() - t0, 'ms, rss', rss());
t0 = Date.now();
for (let i = 0; i < 20000; i += 500) await Promise.all(Array.from({ length: 500 }, (_, k) => post('/v2/words/add', { username: 'u' + (i + k) + 'y'.repeat(5000), word: 'abc' })));
console.log('20 000 utilisateurs (nom de 5000 car.) :', Date.now() - t0, 'ms, rss', rss());
for (const u of ['gros', 'personne']) {
  const ts = [];
  for (let i = 0; i < 5; i++) { const t = performance.now(); await post('/v2/check', { text: 'Bonjour le monde ' + i, language: 'fr-FR', username: u }); ts.push(Math.round(performance.now() - t)); }
  console.log(`/v2/check avec username=${u} :`, ts.join(', '), 'ms');
}
const nfd = (s) => s.normalize('NFD');
for (const t of ['Les élèves ont été très sérieux.', 'Le café était très chaud et sucré.']) for (const v of [t, nfd(t)]) {
  const r = JSON.parse((await post('/v2/check', { text: v, language: 'auto' })).d);
  console.log(v === t ? 'NFC' : 'NFD', JSON.stringify(t), '→', r.language.code, r.language.detectedLanguage.confidence, r.matches.map((m) => m.rule.id + ':' + v.slice(m.offset, m.offset + m.length)).join(' '));
}
