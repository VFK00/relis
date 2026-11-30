// Worker : reçoit {id, text, language, opts, mode} via IPC, renvoie mesures + validation.
import { Engine } from '../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../packages/engine/src/node.ts';
import type { Match } from '../packages/engine/src/types.ts';

const engine = new Engine({ dictionaries: fileDictionaryProvider(), maxTextLength: Number(process.env.MAXLEN ?? 100000) });

function isHigh(c: number) { return c >= 0xd800 && c <= 0xdbff; }
function isLow(c: number) { return c >= 0xdc00 && c <= 0xdfff; }

export function validate(text: string, matches: Match[]) {
  const problems: any[] = [];
  for (const m of matches) {
    const p: string[] = [];
    if (!Number.isInteger(m.offset) || !Number.isInteger(m.length)) p.push('offset/length non entiers');
    if (m.offset < 0 || m.length <= 0 || m.offset + m.length > text.length) p.push('hors bornes');
    const s = m.offset, e = m.offset + m.length;
    if (s > 0 && isLow(text.charCodeAt(s)) && isHigh(text.charCodeAt(s - 1))) p.push('début coupe une paire de substitution');
    if (e < text.length && isLow(text.charCodeAt(e)) && isHigh(text.charCodeAt(e - 1))) p.push('fin coupe une paire de substitution');
    const covered = text.slice(s, e);
    if (/^\p{M}/u.test(covered)) p.push('commence par un diacritique combinant');
    if (e < text.length && /^\p{M}/u.test(text.slice(e, e + 1))) p.push('fin avant un diacritique combinant (graphème coupé)');
    if (e < text.length && text.charCodeAt(e) === 0x200d) p.push('fin avant un ZWJ');
    if (s > 0 && text.charCodeAt(s - 1) === 0x200d) p.push('début après un ZWJ');
    const ctxCovered = m.context.text.slice(m.context.offset, m.context.offset + m.context.length);
    if (ctxCovered !== covered.replace(/[\r\n\u2028\u2029]/g, ' ')) p.push(`contexte incohérent (${JSON.stringify(ctxCovered)} vs ${JSON.stringify(covered)})`);
    if (m.rule.category.id === 'TYPOS' && !/^[\p{L}\p{M}\p{N}'’\-.]+$/u.test(covered)) p.push(`faute d'orthographe sur un non-mot ${JSON.stringify(covered.slice(0, 40))}`);
    for (const r of m.replacements) {
      if (r.value === covered) p.push('suggestion identique au texte');
      if (/[\ud800-\udfff]/.test(r.value) && !/^(?:[\ud800-\udbff][\udc00-\udfff]|[^\ud800-\udfff])*$/.test(r.value)) p.push('suggestion avec surrogate isolé');
    }
    if (m.sentence && !text.includes(m.sentence)) p.push('sentence absente du texte');
    if (p.length) problems.push({ rule: m.rule.id, offset: m.offset, length: m.length, covered: covered.slice(0, 60), repl: m.replacements.slice(0, 3).map((r) => r.value), problems: p });
  }
  return problems;
}

export function applyAll(text: string, matches: Match[], safeOnly = false) {
  // Première suggestion, de la fin vers le début, en sautant les chevauchements.
  const cand = matches.filter((m) => m.replacements.length && (!safeOnly || m.safe)).sort((a, b) => b.offset - a.offset || b.length - a.length);
  let out = text;
  let limit = Infinity;
  let applied = 0, skipped = 0;
  for (const m of cand) {
    if (m.offset + m.length > limit) { skipped++; continue; }
    out = out.slice(0, m.offset) + m.replacements[0]!.value + out.slice(m.offset + m.length);
    limit = m.offset;
    applied++;
  }
  return { out, applied, skipped };
}

process.on('message', async (msg: any) => {
  const { id, text, language = 'fr-FR', opts = {}, mode = 'check' } = msg;
  try {
    global.gc?.();
    const mem0 = process.memoryUsage();
    const t0 = performance.now();
    const res = await engine.check({ text, language, ...opts });
    const ms = performance.now() - t0;
    const mem1 = process.memoryUsage();
    const out: any = {
      id, ok: true, ms: Math.round(ms * 10) / 10, n: res.matches.length, len: text.length,
      heapDeltaMB: Math.round((mem1.heapUsed - mem0.heapUsed) / 1e5) / 10, rssMB: Math.round(mem1.rss / 1e5) / 10,
      lang: res.language.code, detected: res.language.detectedLanguage,
      problems: validate(text, res.matches).slice(0, 15),
      problemCount: validate(text, res.matches).length,
      rules: Object.entries(res.matches.reduce((a: any, m) => ((a[m.rule.id] = (a[m.rule.id] ?? 0) + 1), a), {})),
    };
    if (msg.withMatches) out.matches = res.matches.map((m) => ({ rule: m.rule.id, off: m.offset, len: m.length, cov: text.slice(m.offset, m.offset + m.length), repl: m.replacements.slice(0, 3).map((r) => r.value), safe: !!m.safe }));
    if (mode === 'fixpoint') {
      // Applique toutes les corrections (1re suggestion) puis re-vérifie, jusqu'à 6 itérations.
      const iters: any[] = [];
      let cur = text, prevMatches = res.matches;
      const seen = new Set([cur]);
      for (let it = 0; it < 6; it++) {
        const { out: next, applied, skipped } = applyAll(cur, prevMatches, !!msg.safeOnly);
        if (applied === 0) break;
        const r2 = await engine.check({ text: next, language: res.language.code, ...opts });
        const newOnes = r2.matches.map((m) => ({ rule: m.rule.id, cov: next.slice(m.offset, m.offset + m.length), repl: m.replacements.slice(0, 2).map((r) => r.value) }));
        iters.push({ it, applied, skipped, remaining: r2.matches.length, problems: validate(next, r2.matches).length, sample: newOnes.slice(0, 25), text: next.length < 1500 ? next : next.slice(0, 1500) + '…' });
        if (seen.has(next)) { iters.push({ cycle: true }); break; }
        seen.add(next);
        cur = next; prevMatches = r2.matches;
      }
      out.fix = iters;
    }
    process.send!(out);
  } catch (e: any) {
    process.send!({ id, ok: false, error: String(e?.message ?? e), status: e?.status, code: e?.code });
  }
});
process.send!({ ready: true });
