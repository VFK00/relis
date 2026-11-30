// Pilote : exécute des cas dans un processus enfant avec délai (tue et relance en cas de dépassement).
import { fork } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
let child = null; let readyP = null;
function spawn(env = {}) {
  child = fork(path.join(here, 'engine-worker.ts'), [], { execArgv: ['--import', 'tsx', '--expose-gc', '--max-old-space-size=4096'], env: { ...process.env, ...env }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  readyP = new Promise((r) => child.once('message', r));
  return readyP;
}
export async function run(cases, { timeoutMs = 20000, env = {} } = {}) {
  const results = [];
  await spawn(env);
  // échauffement : charge les dictionnaires
  for (const l of ['fr-FR', 'en-US', 'es', 'de-DE']) await once({ id: 'warm', text: 'warm up text', language: l }, 60000);
  for (const c of cases) {
    const r = await once(c, c.timeoutMs ?? timeoutMs);
    r.name = c.name;
    results.push(r);
    console.error(`[${c.name}] ${r.ok ? `${r.ms} ms, ${r.n} matches, problèmes=${r.problemCount}` : r.timeout ? 'TIMEOUT' : 'ERREUR ' + r.error}`);
  }
  child.kill();
  return results;
}
function once(c, timeoutMs) {
  return new Promise((resolve) => {
    const t = setTimeout(async () => { child.removeListener('message', on); child.kill('SIGKILL'); await spawn(); for (const l of ['fr-FR','en-US','es','de-DE']) await once({ id: 'warm', text: 'warm up', language: l }, 60000); resolve({ id: c.id, ok: false, timeout: true, timeoutMs }); }, timeoutMs);
    const on = (m) => { if (m.ready) return; clearTimeout(t); child.removeListener('message', on); resolve(m); };
    child.on('message', on);
    child.send({ ...c, id: c.id ?? c.name });
  });
}
