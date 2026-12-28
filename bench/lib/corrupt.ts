/**
 * Fautes synthétiques : on abîme une phrase correcte d'une seule faute typée, dont on connaît la
 * position et la correction. Déterministe (graine) pour que deux mesures soient comparables.
 *
 * Toutes les fautes ne sont pas certaines : un échange d'homophones peut, rarement, produire une
 * autre phrase correcte (« Pierre et Marie » → « Pierre est Marie »). Le type le dit (`_ambigu`)
 * quand ce risque n'est pas négligeable ; ces types ne comptent pas dans le seuil bloquant.
 */
import type { SpellChecker } from '../../packages/engine/src/index.ts';

export interface Corruption {
  type: string;
  /** Position dans la phrase d'origine. */
  start: number;
  end: number;
  /** Texte fautif qui remplace original.slice(start, end). */
  wrong: string;
}

export interface ErrorCase {
  wrong: string;
  correct: string;
  type: string;
  source: string;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Word {
  text: string;
  start: number;
  end: number;
}

const WORD_RE = /[\p{L}\p{M}]+(?:[-][\p{L}\p{M}]+)*/gu;

function words(sentence: string): Word[] {
  const out: Word[] = [];
  for (const m of sentence.matchAll(WORD_RE)) out.push({ text: m[0], start: m.index!, end: m.index! + m[0].length });
  return out;
}

function keepCase(source: string, replacement: string): string {
  if (source.length > 1 && source === source.toUpperCase()) return replacement.toUpperCase();
  if (source[0] !== source[0]!.toLowerCase()) return replacement[0]!.toUpperCase() + replacement.slice(1);
  return replacement;
}

/** Échanges d'homophones : [forme correcte, forme fautive, type]. */
const SWAPS: Array<[string, string, string]> = [
  ['a', 'à', 'homophone_a_à'],
  ['à', 'a', 'homophone_a_à'],
  ['on', 'ont', 'homophone_on_ont'],
  ['ont', 'on', 'homophone_on_ont'],
  ['son', 'sont', 'homophone_son_sont'],
  ['sont', 'son', 'homophone_son_sont'],
  ['où', 'ou', 'homophone_ou_où'],
  ['ou', 'où', 'homophone_ou_où_ambigu'],
  ['est', 'et', 'homophone_et_est'],
  ['et', 'est', 'homophone_et_est_ambigu'],
  ['ça', 'sa', 'homophone_ça_sa'],
  ['sa', 'ça', 'homophone_ça_sa'],
  ['peut', 'peu', 'homophone_peu_peut'],
  ['peu', 'peut', 'homophone_peu_peut'],
  ['quant', 'quand', 'homophone_quand_quant'],
  ['là', 'la', 'homophone_la_là_ambigu'],
  ['leurs', 'leur', 'homophone_leur_leurs_ambigu'],
];

const PLURAL_DETERMINERS = new Set(['les', 'des', 'ces', 'mes', 'tes', 'ses', 'nos', 'vos', 'leurs', 'plusieurs', 'quelques', 'certains', 'certaines', 'aux']);
const SINGULAR_DETERMINERS = new Set(['le', 'la', 'un', 'une', 'ce', 'cet', 'cette', 'mon', 'ton', 'ma', 'ta', 'chaque', 'au']);
const AFTER_INFINITIVE = new Set(['pour', 'sans', 'de', 'à', 'pouvoir', 'faut', 'doit', 'peut', 'veut', 'va', 'vont', 'devait', 'pouvait', 'faire']);
const BEFORE_PARTICIPLE = new Set(['a', 'ai', 'as', 'avons', 'avez', 'ont', 'avait', 'avaient', 'été', 'est', 'sont', 'était', 'étaient', 'eu']);
const OBJECT_PRONOUNS = new Set(['le', 'la', 'les', 'lui', 'leur', 'y', 'en', 'ne', 'n', 'se', 's', 'me', 'te', 'nous', 'vous', 'l']);

const AZERTY_NEIGHBOURS: Record<string, string> = {
  a: 'zqs', z: 'aeqs', e: 'zrsd', r: 'etdf', t: 'ryfg', y: 'tugh', u: 'yihj', i: 'uojk', o: 'iplk', p: 'olm',
  q: 'aszw', s: 'qdzex', d: 'sferx', f: 'dgrtc', g: 'fhtyv', h: 'gjyub', j: 'hkuin', k: 'jlio', l: 'kmop', m: 'lp',
  w: 'xqs', x: 'wcsd', c: 'xvdf', v: 'cbfg', b: 'vngh', n: 'bhj',
};

const STRIP_ACCENT: Record<string, string> = { é: 'e', è: 'e', ê: 'e', à: 'a', â: 'a', ù: 'u', û: 'u', î: 'i', ï: 'i', ô: 'o', ç: 'c', ë: 'e' };

/** Toutes les fautes applicables à une phrase, par type. */
export function candidates(sentence: string, speller: SpellChecker, rng: () => number): Map<string, Corruption[]> {
  const ws = words(sentence);
  const out = new Map<string, Corruption[]>();
  const add = (c: Corruption) => {
    const list = out.get(c.type) ?? [];
    list.push(c);
    out.set(c.type, list);
  };
  const lowerOf = (w: Word | undefined) => (w ? w.text.toLowerCase() : '');
  // Mot précédent seulement s'il n'y a qu'une espace entre les deux (pas de ponctuation).
  const prevAdjacent = (i: number): Word | undefined => {
    const p = ws[i - 1];
    if (!p) return undefined;
    return /^ +$/.test(sentence.slice(p.end, ws[i]!.start)) ? p : undefined;
  };

  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]!;
    const lw = w.text.toLowerCase();
    const prev = prevAdjacent(i);
    const lp = lowerOf(prev);
    // Pas de faute dans un nom propre en milieu de phrase (le correcteur n'a aucune chance).
    const capitalised = w.text[0] !== w.text[0]!.toLowerCase();
    // Ne jamais abîmer la partie d'un mot élidé ou d'un mot composé avec apostrophe.
    const before = sentence[w.start - 1];
    const after = sentence[w.end];
    const glued = before === "'" || before === '’' || after === "'" || after === '’';

    for (const [right, wrong, type] of SWAPS) {
      if (lw === right && !glued) add({ type, start: w.start, end: w.end, wrong: keepCase(w.text, wrong) });
    }
    if (lw === "c" && (after === "'" || after === '’') && sentence.slice(w.end + 1, w.end + 4).toLowerCase() === 'est') {
      add({ type: 'homophone_cest_sest', start: w.start, end: w.start + 1, wrong: keepCase(w.text, 's') });
    }

    if (capitalised || glued) continue;

    // Infinitif ↔ participe passé.
    if (lw.length >= 5 && lw.endsWith('er') && AFTER_INFINITIVE.has(lp)) {
      const wrong = lw.slice(0, -2) + 'é';
      if (speller.isCorrect(wrong)) add({ type: 'infinitif_vs_participe', start: w.start, end: w.end, wrong });
    }
    if (lw.length >= 4 && lw.endsWith('é') && BEFORE_PARTICIPLE.has(lp)) {
      const wrong = lw.slice(0, -1) + 'er';
      if (speller.isCorrect(wrong)) add({ type: 'participe_vs_infinitif', start: w.start, end: w.end, wrong });
    }

    // Accord en nombre dans le groupe nominal.
    if (PLURAL_DETERMINERS.has(lp) && lw.length >= 4 && lw.endsWith('s') && !lw.endsWith('ss')) {
      const wrong = lw.slice(0, -1);
      if (speller.isCorrect(wrong)) add({ type: 'accord_gn_pluriel', start: w.start, end: w.end, wrong });
    }
    if (SINGULAR_DETERMINERS.has(lp) && lw.length >= 3 && !/[sxz]$/.test(lw)) {
      const wrong = lw + 's';
      if (speller.isCorrect(wrong)) add({ type: 'accord_gn_singulier', start: w.start, end: w.end, wrong });
    }

    // Accord sujet pronom - verbe.
    if ((lp === 'ils' || lp === 'elles') && lw.length >= 5 && lw.endsWith('ent')) {
      const wrong = lw.slice(0, -2);
      if (speller.isCorrect(wrong)) add({ type: 'accord_sujet_verbe', start: w.start, end: w.end, wrong });
    }
    if ((lp === 'il' || lp === 'elle' || lp === 'on') && !OBJECT_PRONOUNS.has(lw) && lw.length >= 4 && /[^e]e$/.test(lw)) {
      const wrong = lw + 'nt';
      if (speller.isCorrect(wrong)) add({ type: 'accord_sujet_verbe', start: w.start, end: w.end, wrong });
    }

    // Accent oublié.
    if (lw.length >= 4) {
      const positions = [...lw].map((ch, k) => (STRIP_ACCENT[ch] ? k : -1)).filter((k) => k >= 0);
      if (positions.length) {
        const k = positions[Math.floor(rng() * positions.length)]!;
        const chars = [...w.text];
        chars[k] = STRIP_ACCENT[chars[k]!]!;
        const wrong = chars.join('');
        add({ type: speller.isCorrect(wrong) ? 'accent_mot_existant' : 'accent', start: w.start, end: w.end, wrong });
      }
    }

    // Faute de frappe (une opération d'édition).
    if (lw.length >= 5 && /^[a-zàâçéèêëîïôûùüÿœæ]+$/.test(lw)) {
      const chars = [...lw];
      const k = 1 + Math.floor(rng() * (chars.length - 2));
      const op = Math.floor(rng() * 4);
      let wrong: string;
      if (op === 0) wrong = [...chars.slice(0, k), ...chars.slice(k + 1)].join('');
      else if (op === 1) wrong = [...chars.slice(0, k + 1), chars[k]!, ...chars.slice(k + 1)].join('');
      else if (op === 2) wrong = [...chars.slice(0, k), chars[k + 1]!, chars[k]!, ...chars.slice(k + 2)].join('');
      else {
        const near = AZERTY_NEIGHBOURS[chars[k]!];
        if (!near) continue;
        wrong = [...chars.slice(0, k), near[Math.floor(rng() * near.length)]!, ...chars.slice(k + 1)].join('');
      }
      if (wrong !== lw) add({ type: speller.isCorrect(wrong) ? 'frappe_mot_existant' : 'frappe', start: w.start, end: w.end, wrong });
    }
  }

  // Élision défaite : « l'arbre » → « le arbre », « qu'il » → « que il ».
  for (const m of sentence.matchAll(/(?<![\p{L}])([lLdDjJnNmMtTsS]|[qQ]u)['’](?=[\p{L}])/gu)) {
    const base = m[1]!;
    const full = base.toLowerCase() === 'qu' ? 'que' : base.toLowerCase() + 'e';
    add({ type: 'elision', start: m.index!, end: m.index! + m[0].length, wrong: keepCase(base, full) + ' ' });
  }
  return out;
}

export function apply(sentence: string, c: Corruption): string {
  return sentence.slice(0, c.start) + c.wrong + sentence.slice(c.end);
}

/**
 * Une faute par phrase, en équilibrant les types : on prend le type applicable le moins servi.
 */
export function corruptCorpus(sentences: string[], speller: SpellChecker, seed: number, maxPerType: number): ErrorCase[] {
  const rng = mulberry32(seed);
  const served = new Map<string, number>();
  const cases: ErrorCase[] = [];
  for (const sentence of sentences) {
    const options = candidates(sentence, speller, rng);
    let best: string | null = null;
    for (const type of options.keys()) {
      const n = served.get(type) ?? 0;
      if (n >= maxPerType) continue;
      if (best === null || n < (served.get(best) ?? 0)) best = type;
    }
    if (!best) continue;
    const list = options.get(best)!;
    const c = list[Math.floor(rng() * list.length)]!;
    served.set(best, (served.get(best) ?? 0) + 1);
    cases.push({ wrong: apply(sentence, c), correct: sentence, type: best, source: 'synthetique' });
  }
  return cases;
}
