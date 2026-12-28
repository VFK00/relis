// Pression sur l'API : vagues concurrentes de textes réalistes et hostiles, latence de /health
// mesurée en parallèle (blocage de la boucle d'événements), mémoire du processus.
// Usage : node stress/passe2/api-pressure.mjs [port] [pid]
import { frText } from '../corpus.mjs';
import { readFileSync } from 'node:fs';

const port = Number(process.argv[2] ?? 18011);
const pid = process.argv[3];
const base = `http://127.0.0.1:${port}`;

let seed = 5;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const letters = 'abcdefghijklmnopqrstuvwxyzéèàç';
const gib = (n) => {
  let t = '';
  while (t.length < n) {
    let w = '';
    for (let i = 0; i < 3 + Math.floor(rnd() * 10); i++) w += letters[Math.floor(rnd() * letters.length)];
    t += w + ' ';
  }
  return t.slice(0, n);
};
const dutch = (n) => {
  const s = 'Het is vandaag een mooie dag en de kinderen spelen buiten in de tuin terwijl hun ouders koffie drinken. ';
  return s.repeat(Math.ceil(n / s.length)).slice(0, n);
};
const rss = () => {
  if (!pid) return null;
  try {
    return Math.round(Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024);
  } catch {
    return null;
  }
};

async function check(text, language = 'fr-FR') {
  const t0 = performance.now();
  const res = await fetch(`${base}/v2/check`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ text, language }) });
  const body = await res.text();
  return { status: res.status, ms: performance.now() - t0, bytes: body.length };
}

function pct(a, p) {
  const s = [...a].sort((x, y) => x - y);
  return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]);
}

async function wave(name, n, make) {
  let healthMax = 0;
  let healthCount = 0;
  let stop = false;
  const probe = (async () => {
    while (!stop) {
      const t0 = performance.now();
      await fetch(`${base}/health`).then((r) => r.text());
      healthMax = Math.max(healthMax, performance.now() - t0);
      healthCount++;
      await new Promise((r) => setTimeout(r, 50));
    }
  })();
  const t0 = performance.now();
  const results = await Promise.all(Array.from({ length: n }, (_, i) => check(...make(i))));
  stop = true;
  await probe;
  const statuses = results.reduce((acc, r) => ((acc[r.status] = (acc[r.status] ?? 0) + 1), acc), {});
  const ms = results.map((r) => r.ms);
  const line = { vague: name, requêtes: n, total_s: ((performance.now() - t0) / 1000).toFixed(1), statuts: statuses, p50: pct(ms, 0.5), p95: pct(ms, 0.95), max: pct(ms, 1), health_max_ms: Math.round(healthMax), health_n: healthCount, rss_mo: rss() };
  console.log(JSON.stringify(line));
  return line;
}

const out = [];
out.push(await wave('200 × 2 000 car. réalistes', 200, (i) => [frText(2000) + ` ${i}`]));
out.push(await wave('50 × 20 000 car. réalistes', 50, (i) => [frText(20000) + ` ${i}`]));
out.push(await wave('10 × 100 000 car. mots inventés', 10, () => [gib(100000)]));
out.push(await wave('10 × 100 000 car. néerlandais en fr-FR', 10, (i) => [dutch(100000 - i)]));
out.push(await wave('10 × 100 000 car. néerlandais en auto', 10, (i) => [dutch(100000 - i), 'auto']));
out.push(await wave('100 × 5 000 car. mots inventés', 100, () => [gib(5000)]));
console.log(JSON.stringify({ rss_final_mo: rss() }));
