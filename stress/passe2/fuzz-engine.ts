// Fuzzer d'invariants du moteur (passe 2).
// Usage : tsx stress/passe2/fuzz-engine.ts [nombre de textes] [graine]
// Vérifie pour chaque texte, langue et niveau :
//  - aucune exception, aucune erreur de règle (rule_error) ;
//  - offsets valides, pas de paire de substitution coupée, contexte cohérent ;
//  - déterminisme : 2e passage (cache) et moteur sans cache identiques ;
//  - chaque correction « confident » appliquée seule disparaît bien à la vérification suivante ;
//  - « Tout corriger » converge (pas d'oscillation) et ne crée pas de surrogate isolé ;
//  - temps par vérification.
import { Engine, NoCache, type Match } from '../../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../../packages/engine/src/node.ts';
import { applyMany, isConfidentMatch } from '../../packages/engine/src/client/index.ts';
import { FR_SENTENCES, EN_SENTENCES, ES_SENTENCES, DE_SENTENCES } from '../corpus.mjs';
import { writeFileSync } from 'node:fs';

const N = Number(process.argv[2] ?? 300);
let seed = Number(process.argv[3] ?? 99);
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;

const ruleErrors: string[] = [];
const dict = fileDictionaryProvider();
const engine = new Engine({ dictionaries: dict, logger: (e) => e.type === 'rule_error' && ruleErrors.push(`${e.rule}: ${e.error}`) });
const fresh = new Engine({ dictionaries: dict, cache: new NoCache() });

const EXTRA = [
  "Mr. Smith arrived at 10 a.m. He said: \"it's fine\".", 'Les « guillemets »et les ( parenthèses ) .', 'Prix : 12,50 € ou 13.5$ - voir www.exemple.fr/page?x=1.',
  "L'arbre, l'école , qu'il ; jusqu'à ! ?", 'aujourd’hui c’est l’été', 'Le 1er janvier 2026, à 14h30, M. Dupont (né en 1980) est venu.',
  'TOUT EN MAJUSCULES AVEC DES FAUTES COMME ERREURE.', 'e-mail : jean.dupont@exemple.com, @mention #hashtag', 'ça va ? ça va !! ... …',
  'Die Straße ist sehr schön, aber das Hauss nicht.', '¿Qué tal? ¡Muy bien!', "I can't believe it's not butter , isn't it?",
  'Hello world. Bonjour à tous.', '1. Premier point\n2. Second point\n- tiret\n• puce', '— Dialogue, dit-il.\n— Réponse !',
];
const ODD = ['\u00AD', '\u200B', '\u200D', '\u2060', '\uFEFF', '\u0000', '\u0301', '\u0308', '\u00A0', '\u202F', '\t', '\r\n', '\r', '\u2028', '\u2029', '😀', '👨‍👩‍👧', '🇫🇷', '\uD800', '\uDC00', '𝐞', 'İ', 'ß', 'ﬁ', 'Ⅻ', '٣', 'ǅ', "'", '’', '«', '»', '"', '(', ')', '.', ',', ';', ':', '!', '?', '-', '–', '—', '…', ' ', '  ', '\n', '\n\n'];

function mutate(text: string): string {
  const chars = [...text];
  const n = 1 + Math.floor(rnd() * 6);
  for (let k = 0; k < n; k++) {
    const i = Math.floor(rnd() * (chars.length + 1));
    const r = rnd();
    if (r < 0.35) chars.splice(i, 0, pick(ODD));
    else if (r < 0.5 && chars.length) chars.splice(i, 1);
    else if (r < 0.6 && chars[i]) chars[i] = rnd() < 0.5 ? chars[i]!.toUpperCase() : chars[i]!.toLowerCase();
    else if (r < 0.7 && chars[i]) chars[i] = chars[i]!.normalize('NFD');
    else if (r < 0.8) chars.splice(i, 0, ...pick([...FR_SENTENCES, ...EXTRA]).slice(0, Math.floor(rnd() * 30)));
    else if (r < 0.9 && i < chars.length - 1) [chars[i], chars[i + 1]] = [chars[i + 1]!, chars[i]!];
    else chars.splice(i, 0, String.fromCharCode(Math.floor(rnd() * 0x3000)));
  }
  return chars.join('');
}

function makeText(): { text: string; language: string } {
  const r = rnd();
  const pool = r < 0.55 ? FR_SENTENCES : r < 0.7 ? EN_SENTENCES : r < 0.8 ? ES_SENTENCES : r < 0.9 ? DE_SENTENCES : EXTRA;
  const language = pool === FR_SENTENCES ? 'fr-FR' : pool === EN_SENTENCES ? 'en-US' : pool === ES_SENTENCES ? 'es' : pool === DE_SENTENCES ? 'de-DE' : pick(['fr-FR', 'auto', 'en-GB', 'de-CH']);
  const parts: string[] = [];
  const count = 1 + Math.floor(rnd() * 6);
  for (let i = 0; i < count; i++) parts.push(pick(rnd() < 0.8 ? pool : EXTRA));
  let text = parts.join(pick([' ', ' ', '\n', '\n\n', '  ']));
  if (rnd() < 0.8) text = mutate(text);
  return { text, language: rnd() < 0.15 ? 'auto' : language };
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;
function loneSurrogates(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (isHigh(c)) { if (isLow(s.charCodeAt(i + 1))) i++; else n++; }
    else if (isLow(c)) n++;
  }
  return n;
}

function validate(text: string, matches: Match[]): string[] {
  const p: string[] = [];
  for (const m of matches) {
    const s = m.offset, e = m.offset + m.length;
    const tag = `${m.rule.id}@${s}+${m.length}`;
    if (!Number.isInteger(s) || !Number.isInteger(m.length) || s < 0 || m.length <= 0 || e > text.length) { p.push(`${tag} hors bornes`); continue; }
    if (s > 0 && isLow(text.charCodeAt(s)) && isHigh(text.charCodeAt(s - 1))) p.push(`${tag} début coupe une paire`);
    if (e < text.length && isLow(text.charCodeAt(e)) && isHigh(text.charCodeAt(e - 1))) p.push(`${tag} fin coupe une paire`);
    const covered = text.slice(s, e);
    const ctx = m.context.text.slice(m.context.offset, m.context.offset + m.context.length);
    if (ctx !== covered.replace(/[\r\n\u2028\u2029]/g, ' ')) p.push(`${tag} contexte incohérent`);
    for (const r of m.replacements) {
      if (r.value === covered) p.push(`${tag} suggestion identique`);
      if (loneSurrogates(text.slice(0, s) + r.value + text.slice(e)) > loneSurrogates(text)) p.push(`${tag} suggestion qui crée un surrogate isolé`);
    }
    if (m.sentence && !text.includes(m.sentence.replace(/^…|…$/g, ''))) p.push(`${tag} phrase absente du texte`);
    if (m.safe && m.replacements.length !== 1) p.push(`${tag} safe sans suggestion unique`);
    if (m.confident && !m.replacements.length) p.push(`${tag} confident sans suggestion`);
  }
  return p;
}

const strip = (r: { matches: Match[] }) => JSON.stringify(r.matches.map((m) => [m.offset, m.length, m.rule.id, m.replacements.map((x) => x.value), m.message, m.sentence, m.context, m.confident, m.safe]));

const anomalies: Array<Record<string, unknown>> = [];
const timings: number[] = [];
const note = (kind: string, data: Record<string, unknown>) => {
  anomalies.push({ kind, ...data });
};
const counts: Record<string, number> = {};

for (let iter = 0; iter < N; iter++) {
  const { text, language } = makeText();
  const level = rnd() < 0.3 ? 'picky' : 'default';
  const opts = { text, language, level } as const;
  let res;
  try {
    const t0 = performance.now();
    res = await engine.check(opts);
    const ms = performance.now() - t0;
    timings.push(ms);
    if (ms > 300) note('lent', { ms: Math.round(ms), language, len: text.length, text: text.slice(0, 200) });
  } catch (error) {
    note('exception', { error: String(error), language, text });
    continue;
  }
  for (const problem of validate(text, res.matches)) note('invariant', { problem, language, level, text });
  // Déterminisme (cache puis moteur sans cache).
  const again = await engine.check(opts);
  if (strip(again) !== strip(res)) note('cache non déterministe', { language, level, text });
  const nocache = await fresh.check(opts);
  if (strip(nocache) !== strip(res)) note('cache ≠ sans cache', { language, level, text, a: strip(res).slice(0, 400), b: strip(nocache).slice(0, 400) });

  // Chaque correction confiante, appliquée seule, doit faire disparaître l'alerte (même règle, même endroit).
  for (const m of res.matches.filter(isConfidentMatch)) {
    const value = m.replacements[0]!.value;
    const fixed = text.slice(0, m.offset) + value + text.slice(m.offset + m.length);
    const after = await engine.check({ ...opts, text: fixed, language: res.language.code });
    const same = after.matches.find((x) => x.rule.id === m.rule.id && x.offset === m.offset && (x.length === value.length || x.replacements[0]?.value === value));
    counts[m.rule.id] = (counts[m.rule.id] ?? 0) + 1;
    if (same) note('correction qui ne corrige pas', { rule: m.rule.id, covered: text.slice(m.offset, m.offset + m.length), value, again: same.replacements[0]?.value, ctx: m.context.text });
    // Correction qui en déclenche une autre juste à côté (oscillation probable).
    const created = after.matches.filter((x) => x.offset <= m.offset + value.length + 1 && x.offset + x.length >= m.offset - 1 && !res.matches.some((o) => o.rule.id === x.rule.id && o.offset === x.offset));
    for (const c of created) if (isConfidentMatch(c)) note('correction qui crée une alerte confiante', { rule: m.rule.id, covered: text.slice(m.offset, m.offset + m.length), value, newRule: c.rule.id, newCovered: fixed.slice(c.offset, c.offset + c.length), newValue: c.replacements[0]?.value, ctx: fixed.slice(Math.max(0, m.offset - 30), m.offset + value.length + 30) });
  }
  // Tout corriger jusqu'à convergence.
  let current = text;
  const seen = new Set([current]);
  for (let round = 0; round < 6; round++) {
    const r = await engine.check({ ...opts, text: current, language: res.language.code });
    const edits = r.matches.filter(isConfidentMatch).map((m) => ({ offset: m.offset, length: m.length, value: m.replacements[0]!.value }));
    if (!edits.length) break;
    const next = applyMany(current, edits);
    if (loneSurrogates(next) > loneSurrogates(text)) note('tout corriger crée un surrogate isolé', { text });
    if (seen.has(next)) { note('tout corriger oscille', { language, text, current, next }); break; }
    seen.add(next);
    current = next;
    if (round === 5) note('tout corriger ne converge pas', { language, text, current });
  }
}

timings.sort((a, b) => a - b);
const summary = {
  textes: N,
  p50: timings[Math.floor(timings.length / 2)]?.toFixed(1),
  p99: timings[Math.floor(timings.length * 0.99)]?.toFixed(1),
  max: timings.at(-1)?.toFixed(1),
  ruleErrors: [...new Set(ruleErrors)],
  anomalies: Object.entries(anomalies.reduce<Record<string, number>>((acc, a) => ((acc[a.kind as string] = (acc[a.kind as string] ?? 0) + 1), acc), {})),
};
console.log(JSON.stringify(summary, null, 1));
writeFileSync(`stress/passe2/results-fuzz-${process.argv[3] ?? 99}.json`, JSON.stringify({ summary, anomalies, confidentChecked: counts }, null, 1));
