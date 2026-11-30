// Mesure ciblée des saccades de l'extension (G4) : EXT=chemin de l'extension (défaut : ext-dist figée).
import * as ff from './ff.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { FR_SENTENCES } from './corpus.mjs';
const ev = (x) => ff.evaluate(x);
const out = { ext: process.env.EXT ?? 'ext-dist' };
await ff.start(process.env.NOEXT ? { noExtension: true } : process.env.EXT ? { extensionPath: path.resolve(process.env.EXT) } : {});
try {
  // A. Frappe à la fin d'un textarea de ~19 500 caractères (centaines d'alertes).
  await ff.goto('typing.html'); await ev(readFileSync('ff-helpers.js', 'utf8'));
  await ff.realClick(`document.getElementById('t')`);
  const big = Array.from({ length: 400 }, (_, i) => FR_SENTENCES[i % 25] + ` (${i})`).join(' ').slice(0, 19500);
  await ev(`document.execCommand('insertText', false, ${JSON.stringify(big)})`);
  await ev(`__waitStable('#t', 40000)`);
  out.alertes = JSON.parse(await ev(`JSON.stringify(__st('#t'))`)).count;
  await ev('__resetLag()');
  const t0 = Date.now();
  await ff.typeText(' Une phrase ajoutée avec une erreure à la fin.', { chunk: 1, pauseMs: 30 });
  out.frappe50carMs = Date.now() - t0;
  out.lagFrappe = JSON.parse(await ev('JSON.stringify(__lag)'));
  // B. 500 champs puis redimensionnements.
  await ff.goto('many.html'); await ev(readFileSync('ff-helpers.js', 'utf8'));
  for (let i = 0; i < 500; i++) await ff.realClick(`document.getElementById('m${i}')`);
  await ff.sleep(8000);
  await ev('__resetLag()');
  for (const w of [900, 1200, 800, 1280]) { await ff.send('browsingContext.setViewport', { context: ff.context, viewport: { width: w, height: 800 } }); await ff.sleep(300); }
  out.lagResize = JSON.parse(await ev('JSON.stringify(__lag)'));
} catch (e) { out.error = String(e.message); } finally {
  out.perf = ff.consoleLog.filter((l) => /RELISPERF/.test(l.text ?? "")).map((l) => l.text).slice(-12);
  console.log(JSON.stringify(out));
  await ff.stop();
}
