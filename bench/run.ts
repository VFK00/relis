/**
 * Banc de fiabilité du français.
 *
 *   npm run bench                    # tout le corpus
 *   npm run bench -- --max-lines 5000 --per-type 200
 *
 * 1. Texte propre (bench/corpus/clean/*.txt, une phrase par ligne) : toute alerte est une fausse
 *    alerte. On compte les alertes par 10 000 mots, règle par règle, et ce que « Tout corriger »
 *    modifierait (dégâts).
 * 2. Fautes (bench/corpus/errors/*.jsonl réelles + fautes synthétiques tirées du texte propre) :
 *    part des fautes trouvées, part corrigée par la première suggestion, par « Tout corriger »,
 *    et alertes parasites ailleurs dans la phrase.
 * 3. Cohérence : après « Tout corriger », une nouvelle vérification ne doit plus rien signaler sur
 *    les passages corrigés.
 *
 * Écrit bench/report/latest.json, bench/report/RAPPORT.md et bench/report/exemples.md.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine, hashString, resolveLanguage, rulesFor, type Match } from '../packages/engine/src/index.ts';
import { fileDictionaryProvider } from '../packages/engine/src/node.ts';
import { corruptCorpus, mulberry32, type ErrorCase } from './lib/corrupt.ts';
import { applyConfident, applyOne, countWords, diffSpan, overlaps, ruleKey } from './lib/measure.ts';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}
const WRITE_QUALITY_FLAG = process.argv.includes('--write-quality');
const CHECK_FLAG = process.argv.includes('--check');
/**
 * Mode CI : corpus figé et versionné (bench/corpus-ci), texte propre seulement. La qualité générée
 * (rules/quality.ts) ne dépend que de ce corpus, pour être identique en local et dans la CI.
 */
const CI = process.argv.includes('--ci') || WRITE_QUALITY_FLAG || CHECK_FLAG;
const CLEAN_DIR = path.resolve(arg('clean', path.join(ROOT, CI ? 'corpus-ci/clean' : 'corpus/clean')));
const ERRORS_DIR = path.resolve(arg('errors', path.join(ROOT, CI ? 'corpus-ci/errors' : 'corpus/errors')));
const OUT_DIR = path.resolve(arg('out', path.join(ROOT, 'report')));
const MAX_LINES = Number(arg('max-lines', '0')) || Infinity;
const PER_TYPE = Number(arg('per-type', '500'));
const MAX_REAL = Number(arg('max-real', '5000'));
const SEED = Number(arg('seed', '42'));
const LANGUAGE = 'fr-FR';
const BATCH = 100;
const EXAMPLES = 12;
const WRITE_QUALITY = WRITE_QUALITY_FLAG;
const CHECK_QUALITY = CHECK_FLAG;
const QUALITY_FILE = path.join(ROOT, '../packages/engine/src/rules/quality.ts');

/**
 * Seuils de la qualité générée (rules/quality.ts). Une règle du niveau normal qui dépasse
 * DEMOTE_PER10K fausses alertes pour 10 000 mots de texte propre passe au niveau exigeant ; une
 * règle dont « Tout corriger » modifie du texte propre plus de AUTOFIX_PER10K fois pour 10 000 mots
 * demande un clic. Le minimum d'alertes évite de juger sur une ou deux occurrences.
 * L'orthographe (TYPOS) n'est jamais rétrogradée : ses fausses alertes sont des trous du dictionnaire.
 */
const DEMOTE_PER10K = 1.0;
const DEMOTE_MIN_HITS = 3;
const AUTOFIX_PER10K = 0.5;
const AUTOFIX_MIN_HITS = 2;

const engine = new Engine({ dictionaries: fileDictionaryProvider(), cache: null, applyQuality: false });
const check = async (text: string, level: 'default' | 'picky' = 'default'): Promise<Match[]> =>
  (await engine.check({ text, language: LANGUAGE, level })).matches;

// ---------------------------------------------------------------------------------------------
// Corpus

/**
 * Corrections relues de la référence (bench/corpus/clean-fixes.tsv, hors CI) : vraies fautes du
 * « texte propre » (« que il », « au delà », « le le ») et lignes abîmées (nombres supprimés). Une
 * alerte juste sur une faute de la référence n'est pas une fausse alerte. Le rapport en donne le compte.
 */
const referenceFixes = { applied: 0, dropped: 0, entries: 0 };
function readFixes(): Array<[string, string]> {
  const file = path.join(CLEAN_DIR, '..', 'clean-fixes.tsv');
  if (CI || process.argv.includes('--no-fixes') || !existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split('\t'))
    .filter((c) => c.length >= 2 && c[0])
    .map((c) => [c[0]!, c[1]!] as [string, string]);
}

function readClean(): Array<{ text: string; source: string }> {
  if (!existsSync(CLEAN_DIR)) return [];
  const fixes = readFixes();
  referenceFixes.entries = fixes.length;
  const out: Array<{ text: string; source: string }> = [];
  const seen = new Set<string>();
  for (const file of readdirSync(CLEAN_DIR).filter((f) => /\.txt(?:\.gz)?$/.test(f)).sort()) {
    let n = 0;
    const bytes = readFileSync(path.join(CLEAN_DIR, file));
    const content = (file.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8');
    for (const raw of content.split('\n')) {
      let text = raw.trim();
      let dropped = false;
      for (const [wrong, right] of fixes) {
        if (!text.includes(wrong)) continue;
        if (right === '<SUPPRIMER>') dropped = true;
        else {
          referenceFixes.applied += text.split(wrong).length - 1;
          text = text.split(wrong).join(right);
        }
      }
      if (dropped) {
        referenceFixes.dropped++;
        continue;
      }
      if (text.length < 15 || text.length > 800 || seen.has(text)) continue;
      seen.add(text);
      out.push({ text, source: file.replace(/\.txt(?:\.gz)?$/, '') });
      if (++n >= MAX_LINES) break;
    }
  }
  return out;
}

function readErrors(): ErrorCase[] {
  if (!existsSync(ERRORS_DIR)) return [];
  const out: ErrorCase[] = [];
  for (const file of readdirSync(ERRORS_DIR).filter((f) => f.endsWith('.jsonl')).sort()) {
    const source = file.replace(/\.jsonl$/, '');
    const lines = readFileSync(path.join(ERRORS_DIR, file), 'utf8').split('\n').filter(Boolean);
    const rng = mulberry32(SEED);
    // Échantillon reproductible quand le fichier est grand.
    const picked = lines.length > MAX_REAL ? lines.map((l) => [rng(), l] as const).sort((a, b) => a[0] - b[0]).slice(0, MAX_REAL).map((x) => x[1]) : lines;
    for (const line of picked) {
      try {
        const o = JSON.parse(line) as Partial<ErrorCase>;
        if (typeof o.wrong !== 'string' || typeof o.correct !== 'string' || o.wrong === o.correct) continue;
        if (o.wrong.length > 800) continue;
        out.push({ wrong: o.wrong, correct: o.correct, type: `réel:${source}${o.type ? ':' + o.type : ''}`, source });
      } catch {
        /* ligne invalide ignorée */
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Statistiques

interface RuleStats {
  cleanHits: number;
  cleanConfident: number;
  pickyHits: number;
  truePositives: number;
  fixedAtFirst: number;
  collateral: number;
  reAlerts: number;
  examples: string[];
  reAlertExamples: string[];
}
const rules = new Map<string, RuleStats>();
const stat = (key: string): RuleStats => {
  let s = rules.get(key);
  if (!s) rules.set(key, (s = { cleanHits: 0, cleanConfident: 0, pickyHits: 0, truePositives: 0, fixedAtFirst: 0, collateral: 0, reAlerts: 0, examples: [], reAlertExamples: [] }));
  return s;
};

function excerpt(text: string, m: Match): string {
  const from = Math.max(0, m.offset - 60);
  const to = Math.min(text.length, m.offset + m.length + 60);
  const shown = `${from > 0 ? '…' : ''}${text.slice(from, m.offset)}⟦${text.slice(m.offset, m.offset + m.length)}⟧${text.slice(m.offset + m.length, to)}${to < text.length ? '…' : ''}`;
  const fix = m.replacements[0]?.value;
  return `${shown.replace(/\n/g, ' ⏎ ')}${fix !== undefined ? `  → « ${fix} »` : ''}${m.confident ? ' (Tout corriger)' : ''}`;
}

interface TypeStats {
  n: number;
  detected: number;
  fixedAtFirst: number;
  fixedAny: number;
  autofixExact: number;
  autofixDamage: number;
  collateral: number;
  misses: string[];
}
const types = new Map<string, TypeStats>();
const tstat = (key: string): TypeStats => {
  let s = types.get(key);
  if (!s) types.set(key, (s = { n: 0, detected: 0, fixedAtFirst: 0, fixedAny: 0, autofixExact: 0, autofixDamage: 0, collateral: 0, misses: [] }));
  return s;
};

// ---------------------------------------------------------------------------------------------

const sources = new Map<string, { words: number; alerts: number; byRule: Map<string, number> }>();

async function cleanPass(lines: Array<{ text: string; source: string }>): Promise<{ words: number; alertFree: boolean[]; confidentEdits: number }> {
  let words = 0;
  let confidentEdits = 0;
  const alertFree = new Array<boolean>(lines.length).fill(true);
  for (let b = 0; b < lines.length; b += BATCH) {
    const slice = lines.slice(b, b + BATCH);
    const text = slice.map((l) => l.text).join('\n');
    const starts: number[] = [];
    let pos = 0;
    for (const l of slice) {
      starts.push(pos);
      pos += l.text.length + 1;
    }
    const lineOf = (offset: number): number => {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid]! <= offset) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };
    words += countWords(text);
    for (const l of slice) {
      const src = sources.get(l.source) ?? { words: 0, alerts: 0, byRule: new Map() };
      src.words += countWords(l.text);
      sources.set(l.source, src);
    }
    const matches = await check(text);
    for (const m of matches) {
      const src = sources.get(slice[lineOf(m.offset)]!.source)!;
      src.alerts++;
      src.byRule.set(ruleKey(m), (src.byRule.get(ruleKey(m)) ?? 0) + 1);
      const s = stat(ruleKey(m));
      s.cleanHits++;
      if (m.confident) {
        s.cleanConfident++;
        confidentEdits++;
      }
      alertFree[b + lineOf(m.offset)] = false;
      if (s.examples.length < EXAMPLES) {
        const line = lineOf(m.offset);
        const local = { ...m, offset: m.offset - starts[line]! } as Match;
        s.examples.push(excerpt(slice[line]!.text, local));
      }
    }
    if (!CI) {
      // Règles du niveau exigeant, mesurées à part.
      for (const m of await check(text, 'picky')) if (m.rule.tags?.includes('picky')) stat(ruleKey(m)).pickyHits++;
      // Cohérence : « Tout corriger » puis nouvelle vérification.
      await consistency(text, matches);
    }
    if ((b / BATCH) % 20 === 0) process.stderr.write(`\r  texte propre : ${Math.min(b + BATCH, lines.length)} / ${lines.length} lignes`);
  }
  process.stderr.write('\n');
  return { words, alertFree, confidentEdits };
}

async function consistency(text: string, matches: Match[]): Promise<number> {
  const applied = applyConfident(text, matches);
  if (!applied.spans.length) return 0;
  let bad = 0;
  for (const m of await check(applied.text)) {
    // Seules comptent les alertes sur le passage corrigé lui-même (à un mot près), pas celles qui
    // couvrent toute la phrase (phrase trop longue, guillemet non fermé…).
    if (m.length > 40 || m.rule.category.id === 'STYLE' || m.rule.category.id === 'REPETITIONS_STYLE') continue;
    const hit = applied.spans.find((s) => overlaps(m, s));
    if (hit) {
      const s = stat(hit.rule);
      s.reAlerts++;
      if (s.reAlertExamples.length < EXAMPLES) s.reAlertExamples.push(`${excerpt(applied.text, m)}  [${ruleKey(m)}]`);
      bad++;
    }
  }
  return bad;
}

/** Qualité appliquée aux fautes (voir main) : ce que l'utilisateur voit au niveau par défaut. */
const seen = { demoted: new Set<string>(), noAutofix: new Set<string>() };
function asSeen(matches: Match[]): Match[] {
  const hit = (set: Set<string>, m: Match) => set.has(m.rule.id) || set.has(ruleKey(m));
  return matches.filter((m) => !hit(seen.demoted, m)).map((m) => (hit(seen.noAutofix, m) ? { ...m, confident: false } : m));
}

async function errorPass(cases: ErrorCase[]): Promise<void> {
  let i = 0;
  for (const c of cases) {
    const t = tstat(c.type);
    t.n++;
    const span = diffSpan(c.wrong, c.correct);
    const matches = asSeen(await check(c.wrong));
    const touching = matches.filter((m) => overlaps(m, span));
    const others = matches.filter((m) => !overlaps(m, span));
    if (touching.length) {
      t.detected++;
      for (const m of touching) stat(ruleKey(m)).truePositives++;
      const first = touching.some((m) => m.replacements[0] && same(applyOne(c.wrong, m, m.replacements[0].value), c.correct));
      const any = touching.some((m) => m.replacements.some((r) => same(applyOne(c.wrong, m, r.value), c.correct)));
      if (first) {
        t.fixedAtFirst++;
        for (const m of touching) if (m.replacements[0] && same(applyOne(c.wrong, m, m.replacements[0].value), c.correct)) stat(ruleKey(m)).fixedAtFirst++;
      }
      if (any) t.fixedAny++;
    } else if (t.misses.length < EXAMPLES) {
      const fixLen = c.correct.length - c.wrong.length + (span.end - span.start);
      const from = Math.max(0, span.start - 50);
      t.misses.push(
        `${from > 0 ? '…' : ''}${c.wrong.slice(from, span.start)}⟦${c.wrong.slice(span.start, span.end)} → ${c.correct.slice(span.start, span.start + fixLen)}⟧${c.wrong.slice(span.end, span.end + 50)}`,
      );
    }
    // Les fautes réelles peuvent contenir d'autres fautes : les alertes ailleurs ne sont des
    // parasites certains que pour les fautes synthétiques (phrase sans alerte avant la faute).
    if (c.source === 'synthetique') {
      t.collateral += others.length;
      for (const m of others) stat(ruleKey(m)).collateral++;
    }
    const auto = applyConfident(c.wrong, matches);
    if (same(auto.text, c.correct)) t.autofixExact++;
    // Dégât : « Tout corriger » modifie un passage hors de la faute (synthétique : passage correct).
    if (c.source === 'synthetique' && matches.some((m) => m.confident && m.replacements.length && !overlaps(m, span))) t.autofixDamage++;
    await consistency(c.wrong, matches);
    if (++i % 500 === 0) process.stderr.write(`\r  fautes : ${i} / ${cases.length}`);
  }
  process.stderr.write('\n');
}

// ---------------------------------------------------------------------------------------------

interface Totals {
  effectiveAlertsPer10k: number;
  effectiveAutofixPer10k: number;
  reAlerts: number;
}

/**
 * Borne basse de Wilson (95 %) : le taux qu'on peut garantir, pas celui qu'on a eu la chance
 * d'observer. 40 sur 40 ne vaut que 91 % ; 400 sur 400, 99 %.
 */
function wilsonLower(successes: number, n: number, z = 1.96): number {
  if (n === 0) return 0;
  const p = successes / n;
  const z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
}

/**
 * Score hardcore, de 0 à 100 = 100 × √(fiabilité × couverture). Pensé pour ne pas se gonfler :
 *
 * - fiabilité = 1 / (1 + E / 10), où E compte, pour 10 000 mots de texte correct, les alertes
 *   vues au niveau par défaut + 10 × les modifications de « Tout corriger » + 10 × les
 *   corrections qui déclenchent une nouvelle alerte. Une correction automatique fausse coûte
 *   dix fausses alertes. E = 10 donne 0,5 ; E = 1, 0,91 ;
 * - couverture = moyenne géométrique, sur chaque type de faute (types ambigus exclus, fautes
 *   réelles comptées deux fois), de la borne basse de Wilson du taux corrigé au premier choix,
 *   avec un plancher de 1 %. Un type ignoré fait chuter tout le score : on ne compense pas une
 *   faiblesse par une force ;
 * - la racine carrée de leur produit (moyenne géométrique) : il faut les deux à la fois.
 */
function hardcoreScore(totals: Totals, typeRows: Array<{ type: string; n: number; fixedAtFirst: number }>, words: number) {
  const weightedErrors = totals.effectiveAlertsPer10k + 10 * totals.effectiveAutofixPer10k + 10 * per10k(totals.reAlerts, words);
  const reliability = 1 / (1 + weightedErrors / 10);
  const parts = typeRows
    .filter((t) => t.n >= 20 && !t.type.endsWith('_ambigu'))
    .flatMap((t) => {
      const rate = Math.max(0.01, wilsonLower(t.fixedAtFirst, t.n));
      return t.type.startsWith('réel:') ? [{ type: t.type, rate }, { type: t.type, rate }] : [{ type: t.type, rate }];
    });
  const coverage = parts.length ? Math.exp(parts.reduce((sum, p) => sum + Math.log(p.rate), 0) / parts.length) : 0;
  const weakest = parts.length ? parts.reduce((a, b) => (b.rate < a.rate ? b : a)) : undefined;
  return {
    score: 100 * Math.sqrt(reliability * coverage),
    reliability,
    coverage,
    weightedErrors,
    weakest: weakest ? `${weakest.type} (${(100 * weakest.rate).toFixed(1)} %)` : '-',
  };
}

/** Égalité à l'apostrophe près : le moteur suit l'apostrophe dominante du texte, droite ou courbe. */
const same = (a: string, b: string): boolean => a.replace(/’/g, "'") === b.replace(/’/g, "'");
const pct = (a: number, b: number): string => (b ? `${((100 * a) / b).toFixed(1)} %` : '-');
const per10k = (a: number, words: number): number => (words ? (10_000 * a) / words : 0);

async function main(): Promise<void> {
  const started = Date.now();
  const clean = readClean();
  const real = readErrors();
  if (!clean.length && !real.length) {
    console.error(`Aucun corpus : placez des .txt dans ${CLEAN_DIR} ou des .jsonl dans ${ERRORS_DIR}.`);
    process.exit(2);
  }
  console.error(`Corpus propre : ${clean.length} lignes ; fautes réelles : ${real.length}`);
  const { words, alertFree, confidentEdits } = await cleanPass(clean);
  // Les fautes sont mesurées comme l'utilisateur les voit : règles rétrogradées par la qualité
  // mesurée ci-dessus retirées, « Tout corriger » retiré là où il demande un clic.
  if (!CI) {
    const provisional = qualityFile(
      [...rules.entries()].map(([rule, st]) => ({ rule, cleanHits: st.cleanHits, cleanConfident: st.cleanConfident, cleanPer10k: per10k(st.cleanHits, words), confidentPer10k: per10k(st.cleanConfident, words) })),
      words,
    );
    seen.demoted = new Set(provisional.demoted);
    seen.noAutofix = new Set(provisional.noAutofix);
  }

  const speller = await engine.speller(resolveLanguage(LANGUAGE));
  const rng = mulberry32(SEED);
  const pool = clean
    .filter((_, i) => alertFree[i])
    .map((l) => [rng(), l.text] as const)
    .sort((a, b) => a[0] - b[0])
    .map((x) => x[1]);
  const synthetic = CI ? [] : corruptCorpus(pool, speller, SEED, PER_TYPE);
  console.error(`Fautes synthétiques : ${synthetic.length} (sur ${pool.length} phrases sans alerte)`);
  await errorPass([...synthetic, ...real]);

  const descriptors = new Map(engine.rules(LANGUAGE).map((d) => [d.id, d]));
  const ruleRows = [...rules.entries()].map(([key, s]) => {
    const id = key.split('/')[0]!;
    const d = descriptors.get(id);
    return {
      rule: key,
      picky: d?.picky ?? false,
      category: d?.category.id ?? '?',
      ...s,
      cleanPer10k: per10k(s.cleanHits, words),
      confidentPer10k: per10k(s.cleanConfident, words),
      pickyPer10k: per10k(s.pickyHits, words),
    };
  });
  ruleRows.sort((a, b) => b.cleanPer10k - a.cleanPer10k || b.pickyPer10k - a.pickyPer10k);
  const typeRows = [...types.entries()].map(([type, s]) => ({ type, ...s })).sort((a, b) => a.type.localeCompare(b.type));

  const totals = {
    date: new Date().toISOString(),
    seconds: Math.round((Date.now() - started) / 1000),
    cleanLines: clean.length,
    cleanWords: words,
    cleanAlerts: ruleRows.reduce((n, r) => n + r.cleanHits, 0),
    cleanAlertsPer10k: per10k(ruleRows.reduce((n, r) => n + r.cleanHits, 0), words),
    autofixEditsPer10k: per10k(confidentEdits, words),
    syntheticCases: synthetic.length,
    realCases: real.length,
    reAlerts: ruleRows.reduce((n, r) => n + r.reAlerts, 0),
  };
  // Ce que voit l'utilisateur au niveau par défaut, une fois la qualité mesurée appliquée.
  const quality = qualityFile(ruleRows, words);
  const demotedKey = (key: string) => quality.demoted.includes(key) || quality.demoted.includes(key.split('/')[0]!);
  const noAutofixKey = (key: string) => quality.noAutofix.includes(key) || quality.noAutofix.includes(key.split('/')[0]!);
  const effective = ruleRows.filter((r) => !r.picky && !demotedKey(r.rule));
  Object.assign(totals, {
    effectiveAlertsPer10k: per10k(effective.reduce((n, r) => n + r.cleanHits, 0), words),
    effectiveAutofixPer10k: per10k(effective.filter((r) => !noAutofixKey(r.rule)).reduce((n, r) => n + r.cleanConfident, 0), words),
  });
  const hardcore = hardcoreScore(totals as Totals, typeRows, words);
  Object.assign(totals, { hardcore });
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, 'latest.json'), JSON.stringify({ totals, rules: ruleRows.map(({ examples, reAlertExamples, ...r }) => r), types: typeRows.map(({ misses, ...t }) => t) }, null, 2) + '\n');

  const md: string[] = [];
  md.push(`# Banc de fiabilité : français`, '');
  md.push(`Mesure du ${totals.date.slice(0, 16).replace('T', ' ')} UTC, ${totals.seconds} s.`, '');
  md.push(`| Mesure | Valeur |`, `|---|---|`);
  md.push(`| Texte propre | ${totals.cleanLines} phrases, ${totals.cleanWords} mots |`);
  if (referenceFixes.entries) md.push(`| Corrections relues de la référence (clean-fixes.tsv) | ${referenceFixes.entries} entrées : ${referenceFixes.applied} fautes corrigées, ${referenceFixes.dropped} lignes abîmées retirées |`);
  md.push(`| Alertes sur texte propre, toutes règles du niveau normal (avant qualité) | ${totals.cleanAlerts}, soit ${totals.cleanAlertsPer10k.toFixed(1)} pour 10 000 mots |`);
  md.push(`| Modifications de « Tout corriger » sur texte propre (avant qualité) | ${totals.autofixEditsPer10k.toFixed(2)} pour 10 000 mots |`);
  md.push(`| **Alertes vues au niveau par défaut** (règles rétrogradées retirées) | **${(totals as { effectiveAlertsPer10k: number }).effectiveAlertsPer10k.toFixed(1)} pour 10 000 mots** |`);
  md.push(`| **« Tout corriger » au niveau par défaut** | **${(totals as { effectiveAutofixPer10k: number }).effectiveAutofixPer10k.toFixed(2)} pour 10 000 mots** |`);
  md.push(`| Fautes testées | ${totals.syntheticCases} synthétiques, ${totals.realCases} réelles |`);
  md.push(`| Corrections incohérentes (nouvelle alerte sur un passage corrigé) | ${totals.reAlerts} |`);
  md.push(`| **Score hardcore** (0-100) | **${hardcore.score.toFixed(1)}** : fiabilité ${(100 * hardcore.reliability).toFixed(1)} × couverture ${(100 * hardcore.coverage).toFixed(1)} ; erreurs pondérées ${hardcore.weightedErrors.toFixed(1)} /10 000 mots ; maillon faible : ${hardcore.weakest} |`, '');
  md.push(`## Par source de texte propre`, '');
  md.push(`| Source | Mots | Alertes /10 000 mots | Règles les plus fréquentes |`, `|---|---:|---:|---|`);
  for (const [name, src] of [...sources].sort((a, b) => b[1].words - a[1].words)) {
    const top = [...src.byRule].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([r, n]) => `${r} (${n})`).join(', ');
    md.push(`| ${name} | ${src.words} | ${per10k(src.alerts, src.words).toFixed(1)} | ${top} |`);
  }
  md.push('');
  md.push(`## Fausses alertes par règle (texte propre)`, '');
  md.push(`| Règle | Alertes | /10 000 mots | dont Tout corriger | Exigeant /10 000 | Vrais positifs | Corrigés 1er choix | Parasites | Incohérences |`);
  md.push(`|---|---:|---:|---:|---:|---:|---:|---:|---:|`);
  for (const r of ruleRows) {
    md.push(`| ${r.rule}${r.picky ? ' (exigeant)' : ''} | ${r.cleanHits} | ${r.cleanPer10k.toFixed(2)} | ${r.cleanConfident} | ${r.pickyPer10k.toFixed(2)} | ${r.truePositives} | ${r.fixedAtFirst} | ${r.collateral} | ${r.reAlerts} |`);
  }
  md.push('', `## Fautes trouvées, par type`, '');
  md.push(`| Type | Cas | Trouvées | Corrigées 1er choix | Corrigées (une suggestion) | Tout corriger exact | Parasites |`);
  md.push(`|---|---:|---:|---:|---:|---:|---:|`);
  for (const t of typeRows) {
    md.push(`| ${t.type} | ${t.n} | ${pct(t.detected, t.n)} | ${pct(t.fixedAtFirst, t.n)} | ${pct(t.fixedAny, t.n)} | ${pct(t.autofixExact, t.n)} | ${t.collateral} |`);
  }
  writeFileSync(path.join(OUT_DIR, 'RAPPORT.md'), md.join('\n') + '\n');

  const ex: string[] = [`# Exemples`, '', `## Fausses alertes sur texte propre`, ''];
  for (const r of ruleRows.filter((r) => r.examples.length)) {
    ex.push(`### ${r.rule} (${r.cleanHits})`, '', ...r.examples.map((e) => `- ${e}`), '');
  }
  ex.push(`## Corrections incohérentes (texte après « Tout corriger », nouvelle alerte)`, '');
  for (const r of ruleRows.filter((r) => r.reAlertExamples.length)) ex.push(`### ${r.rule} (${r.reAlerts})`, '', ...r.reAlertExamples.map((e) => `- ${e}`), '');
  ex.push(`## Fautes manquées`, '');
  for (const t of typeRows.filter((t) => t.misses.length)) ex.push(`### ${t.type}`, '', ...t.misses.map((e) => `- ${e}`), '');
  writeFileSync(path.join(OUT_DIR, 'exemples.md'), ex.join('\n') + '\n');

  const current = existsSync(QUALITY_FILE) ? readFileSync(QUALITY_FILE, 'utf8') : '';
  if (WRITE_QUALITY) {
    writeFileSync(QUALITY_FILE, quality.source);
    console.error(`Qualité écrite : ${quality.demoted.length} règle(s) rétrogradée(s), ${quality.noAutofix.length} sans « Tout corriger ».`);
  }

  console.log(md.slice(0, 15).join('\n'));
  console.log(`\nRapport : ${path.relative(process.cwd(), path.join(OUT_DIR, 'RAPPORT.md'))}`);
  if (CHECK_QUALITY && current !== quality.source) {
    console.error(
      `\nÉCHEC : packages/engine/src/rules/quality.ts ne correspond plus aux mesures.\n` +
        `  Attendu : rétrogradées [${quality.demoted.join(', ')}] ; sans Tout corriger [${quality.noAutofix.join(', ')}].\n` +
        `  Corrigez les règles concernées, ou relancez « npm run bench:quality » et commitez le fichier.`,
    );
    process.exit(1);
  }
}

interface QualityRow {
  rule: string;
  cleanHits: number;
  cleanConfident: number;
  cleanPer10k: number;
  confidentPer10k: number;
}

function qualityFile(rows: QualityRow[], words: number): { source: string; demoted: string[]; noAutofix: string[] } {
  const raw = new Map(rulesFor(resolveLanguage(LANGUAGE)).map((r) => [r.id, r]));
  const eligible = (key: string): boolean => {
    const rule = raw.get(key.split('/')[0]!);
    // L'orthographe dans son ensemble n'est jamais rétrogradée ; ses sous-règles (« accent sur
    // la majuscule ») peuvent l'être.
    return Boolean(rule && (rule.category !== 'TYPOS' || key.includes('/')));
  };
  const normal = (key: string): boolean => {
    const rule = raw.get(key.split('/')[0]!);
    return Boolean(rule && !rule.picky && !rule.defaultOff);
  };
  const demoted = rows
    .filter((r) => eligible(r.rule) && normal(r.rule) && r.cleanHits >= DEMOTE_MIN_HITS && r.cleanPer10k > DEMOTE_PER10K)
    .map((r) => r.rule)
    .sort();
  const noAutofix = rows
    .filter((r) => eligible(r.rule) && !demoted.includes(r.rule) && r.cleanConfident >= AUTOFIX_MIN_HITS && r.confidentPer10k > AUTOFIX_PER10K)
    .map((r) => r.rule)
    .sort();
  const version = hashString(JSON.stringify({ demoted, noAutofix }));
  const list = (keys: string[]) => (keys.length ? `[\n${keys.map((k) => `  '${k}',`).join('\n')}\n]` : '[]');
  const source = `/**
 * Qualité mesurée des règles, GÉNÉRÉE par le banc de fiabilité (\`npm run bench:quality\`).
 * Ne pas modifier à la main : relancer le banc. La vérification continue échoue si ce fichier ne
 * correspond plus aux mesures (\`npm run bench:check\`).
 *
 * Seuils : plus de ${DEMOTE_PER10K} fausse(s) alerte(s) pour 10 000 mots de texte propre (au moins ${DEMOTE_MIN_HITS}) → niveau
 * exigeant ; « Tout corriger » qui modifie du texte propre plus de ${AUTOFIX_PER10K} fois pour 10 000 mots (au moins
 * ${AUTOFIX_MIN_HITS}) → un clic est demandé. Corpus : ${words} mots.
 *
 * Clés : identifiant de règle, ou « règle/sous-identifiant ».
 */
export const QUALITY_VERSION = '${version}';

/**
 * Trop de fausses alertes sur du texte correct : ces alertes ne sortent qu'au niveau « exigeant »
 * (ou si la règle est explicitement activée).
 */
export const DEMOTED: ReadonlySet<string> = new Set<string>(${list(demoted)});

/** Alertes que « Tout corriger » ne doit pas appliquer : elles demandent un clic. */
export const NO_AUTOFIX: ReadonlySet<string> = new Set<string>(${list(noAutofix)});

export function qualityKey(rule: string, subId?: string): string {
  return subId ? \`\${rule}/\${subId}\` : rule;
}

export const isDemoted = (rule: string, subId?: string): boolean => DEMOTED.has(rule) || (subId !== undefined && DEMOTED.has(qualityKey(rule, subId)));
export const isNoAutofix = (rule: string, subId?: string): boolean => NO_AUTOFIX.has(rule) || (subId !== undefined && NO_AUTOFIX.has(qualityKey(rule, subId)));
`;
  return { source, demoted, noAutofix };
}

await main();
