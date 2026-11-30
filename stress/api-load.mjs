import http from 'node:http';
import { execSync } from 'node:child_process';
import { frText, FR_SENTENCES, pick } from './corpus.mjs';
const PORT = Number(process.env.APIPORT ?? 18010);
const PID = process.env.APIPID;
const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity });
const rss = () => PID ? Number(execSync(`ps -o rss= -p ${PID}`).toString().trim()) / 1024 : NaN;
function post(body, ctype = 'application/x-www-form-urlencoded', path = '/v2/check') {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const req = http.request({ host: '127.0.0.1', port: PORT, path, method: 'POST', agent, headers: { 'content-type': ctype, 'content-length': Buffer.byteLength(body) } }, (res) => {
      let n = 0; res.on('data', (d) => (n += d.length)); res.on('end', () => resolve({ status: res.statusCode, ms: performance.now() - t0, bytes: n }));
    });
    req.on('error', (e) => resolve({ status: 'ERR:' + e.code, ms: performance.now() - t0 }));
    req.setTimeout(120000, () => { req.destroy(new Error('timeout')); });
    req.end(body);
  });
}
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];
async function wave(name, n, mk) {
  const before = rss();
  const t0 = performance.now();
  const rs = await Promise.all(Array.from({ length: n }, (_, i) => post(mk(i))));
  const wall = performance.now() - t0;
  const ms = rs.map((r) => r.ms).sort((a, b) => a - b);
  const statuses = rs.reduce((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {});
  const row = { name, n, wallMs: Math.round(wall), rps: Math.round(n / (wall / 1000)), p50: Math.round(pct(ms, 50)), p95: Math.round(pct(ms, 95)), p99: Math.round(pct(ms, 99)), max: Math.round(ms.at(-1)), statuses, rssBeforeMB: Math.round(before), rssAfterMB: Math.round(rss()) };
  console.log(JSON.stringify(row));
  return row;
}
const rows = [];
const form = (text, extra = {}) => new URLSearchParams({ text, language: 'fr-FR', ...extra }).toString();
rows.push(await wave('500 petites (même texte, cache)', 500, () => form("Je suis aller a l'ecole!")));
rows.push(await wave('500 petites distinctes', 500, (i) => form(`${pick(FR_SENTENCES)} Numéro ${i} ${Math.random()}.`)));
rows.push(await wave('1000 petites distinctes', 1000, (i) => form(`${pick(FR_SENTENCES)} ${pick(FR_SENTENCES)} N°${i} ${Math.random()}.`)));
rows.push(await wave('2000 petites distinctes', 2000, (i) => form(`${pick(FR_SENTENCES)} ${pick(FR_SENTENCES)} N°${i} ${Math.random()}.`)));


rows.push(await (async () => { const r = []; const t0 = performance.now(); const rs = await Promise.all(Array.from({ length: 2000 }, (_, i) => post(JSON.stringify({ text: pick(FR_SENTENCES) + ' ' + i, language: 'auto' }), 'application/json'))); const ms = rs.map((x) => x.ms).sort((a, b) => a - b); const row = { name: '2000 JSON langue auto', p50: Math.round(pct(ms, 50)), p99: Math.round(pct(ms, 99)), statuses: rs.reduce((a, x) => ((a[x.status] = (a[x.status] ?? 0) + 1), a), {}) }; console.log(JSON.stringify(row)); return row; })());
global.gc?.();
await new Promise((r) => setTimeout(r, 3000));
console.log(JSON.stringify({ rssFinalMB: Math.round(rss()) }));
const { writeFileSync } = await import('node:fs');
writeFileSync('results-api-load-2.json', JSON.stringify(rows, null, 1));
