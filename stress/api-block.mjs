// Une seule requête « mot long » bloque-t-elle tout le serveur ? (et l'annulation client l'arrête-t-elle ?)
import { execSync } from 'node:child_process';
const BASE = 'http://127.0.0.1:18010';
const PID = process.env.APIPID;
const rss = () => Math.round(Number(execSync(`ps -o rss= -p ${PID}`).toString()) / 1024);
const rnd = (n) => Array.from({ length: n }, (_, i) => 'abcdefghijklmnopqrstuvwxyz'[(i * 7919 + 13) % 26]).join('');
async function health() { const t0 = performance.now(); await fetch(BASE + '/health'); return Math.round(performance.now() - t0); }
console.log('health au repos', await health(), 'ms, rss', rss(), 'Mo');
// 1) requête lourde + health en parallèle
const word = rnd(1600);
const heavy = fetch(BASE + '/v2/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `Le ${word} est long.`, language: 'fr-FR' }) }).then(async (r) => ({ status: r.status }));
await new Promise((r) => setTimeout(r, 100));
const t0 = performance.now();
console.log('health pendant un mot de 1600 lettres :', await health(), 'ms');
console.log('requête lourde :', await heavy, Math.round(performance.now() - t0 + 100), 'ms');
// 2) annulation : client abandonne après 200 ms ; le serveur continue-t-il ?
const ac = new AbortController();
const w2 = rnd(2400);
const p = fetch(BASE + '/v2/check', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `Le ${w2} est long.`, language: 'fr-FR' }) }).catch((e) => 'annulée');
setTimeout(() => ac.abort(), 200);
await p;
await new Promise((r) => setTimeout(r, 50));
console.log('health juste après annulation client (mot 2400 lettres) :', await health(), 'ms');
// 3) 100k car. faits de 60 mots de 1600 lettres : temps de blocage estimé — on mesure 5 mots
const five = Array.from({ length: 5 }, (_, i) => rnd(1600 + i)).join(' ');
let t = performance.now();
const r3 = await fetch(BASE + '/v2/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: five, language: 'fr-FR' }) });
console.log('5 mots de 1600 lettres (8 ko) :', r3.status, Math.round(performance.now() - t), 'ms ; rss', rss(), 'Mo');
// 4) même texte : le cache évite-t-il le recalcul ?
t = performance.now();
await fetch(BASE + '/v2/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: five, language: 'fr-FR' }) });
console.log('même texte (cache) :', Math.round(performance.now() - t), 'ms');
