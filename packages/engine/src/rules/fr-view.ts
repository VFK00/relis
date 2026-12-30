/**
 * Lecture d'une phrase française avec le lexique : analyses par mot (mises en cache), groupe nominal,
 * formes fléchies. Partagé par les règles d'accord (fr-accord.ts) et de forme verbale (fr-verbes.ts).
 */
import type { Analysis, Lexicon } from '../lexicon/lexicon.ts';
import type { Token } from '../text/tokenize.ts';
import { analysesOf } from './morpho.ts';
import { lower, type RuleContext } from './types.ts';

export type Gender = 'm' | 'f';
export type Num = 's' | 'p';

const FINITE = new Set(['indicative', 'subjunctive', 'conditional']);
export const isVerb = (a: Analysis): boolean => a.pos === 'verb' || a.pos === 'auxiliary';
export const finite = (a: Analysis): boolean => isVerb(a) && FINITE.has(a.mood ?? '');
export const imperative = (a: Analysis): boolean => isVerb(a) && a.mood === 'imperative';
export const infinitive = (a: Analysis): boolean => isVerb(a) && a.mood === 'infinitive';
export const pastParticiple = (a: Analysis): boolean => isVerb(a) && a.mood === 'participle' && a.tense === 'past';
export const adjectival = (a: Analysis): boolean => a.pos === 'adjective' || pastParticiple(a);
export const hasGender = (a: Analysis, g: Gender): boolean => !a.gender || a.gender === 'e' || a.gender === g;
export const hasNumber = (a: Analysis, n: Num): boolean => !a.number || a.number === 'i' || a.number === n;

export interface View {
  tokens: Token[];
  word(i: number): Token | undefined;
  low(i: number): string;
  of(i: number): Analysis[];
  analyses(form: string): Analysis[];
  /** Le mot i et le suivant ne sont séparés que par des espaces, ou soudés par une élision. */
  glued(i: number): boolean;
  /** Le mot i ouvre une phrase. */
  opens(i: number): boolean;
  /** Bornes [début, fin[ de la phrase du mot i, en indices de `tokens`. */
  sentence(i: number): [number, number];
  /** Mot en minuscules, non élidé, sans trait d'union : candidat à une correction. */
  plain(i: number): boolean;
  adverb(i: number): boolean;
}

/** Une seule lecture par paragraphe, partagée entre les règles. */
const views = new WeakMap<RuleContext, View>();
export function viewOf(ctx: RuleContext, lexicon: Lexicon): View {
  let view = views.get(ctx);
  if (!view) views.set(ctx, (view = read(ctx, lexicon)));
  return view;
}

const NONE: Analysis[] = [];

function read(ctx: RuleContext, lexicon: Lexicon): View {
  const tokens = ctx.significant;
  const cache = new Map<string, Analysis[]>();
  const analyses = (form: string): Analysis[] => {
    let found = cache.get(form);
    if (!found) cache.set(form, (found = analysesOf(lexicon, form)));
    return found;
  };
  const bounds: Array<[number, number]> = new Array(tokens.length);
  let at = 0;
  for (const s of ctx.sentences) {
    const from = at;
    while (at < tokens.length && tokens[at]!.start < s.end) at++;
    for (let k = from; k < at; k++) bounds[k] = [from, at];
  }
  const word = (i: number): Token | undefined => (tokens[i]?.kind === 'word' ? tokens[i] : undefined);
  const lows = tokens.map((x) => (x.kind === 'word' ? lower(x) : ''));
  const readings: Array<Analysis[] | undefined> = new Array(tokens.length);
  const of = (i: number): Analysis[] => (word(i) ? (readings[i] ??= analyses(tokens[i]!.text)) : NONE);
  return {
    tokens,
    word,
    low: (i) => lows[i] ?? '',
    of,
    analyses,
    glued: (i) => {
      const a = tokens[i];
      const b = tokens[i + 1];
      if (!a || !b) return false;
      const between = ctx.text.slice(a.end, b.start);
      return between === '' ? Boolean(a.elided) : /^[^\S\n]+$/u.test(between);
    },
    opens: (i) => bounds[i]?.[0] === i,
    sentence: (i) => bounds[i] ?? [0, tokens.length],
    plain: (i) => {
      const w = word(i);
      return Boolean(w && !w.elided && /^\p{Ll}{2,}$/u.test(w.text) && ctx.text[w.end] !== '-' && ctx.text[w.start - 1] !== '-');
    },
    adverb: (i) => {
      const an = of(i);
      return an.length > 0 && an.every((a) => a.pos === 'adverb');
    },
  };
}

/** Terminaisons du masculin singulier d'où dérive une forme (« actives » → « actif »). */
const TO_BASE: Array<[RegExp, string]> = [
  [/es$/u, ''], [/e$/u, ''], [/s$/u, ''], [/aux$/u, 'al'], [/eaux$/u, 'eau'], [/euses?$/u, 'eux'], [/euses?$/u, 'eur'], [/ives?$/u, 'if'], [/elles?$/u, 'el'],
  [/enne?s?$/u, 'en'], [/onnes?$/u, 'on'], [/ères?$/u, 'er'], [/ètes?$/u, 'et'], [/ettes?$/u, 'et'], [/trices?$/u, 'teur'], [/ches?$/u, 'c'], [/sses?$/u, 's'], [/illes?$/u, 'il'], [/gues?$/u, 'g'],
];
const FROM_BASE: Record<Gender, Record<Num, Array<[RegExp, string]>>> = {
  m: { s: [[/$/u, '']], p: [[/$/u, 's'], [/al$/u, 'aux'], [/(eau|eu)$/u, '$1x'], [/$/u, '']] },
  f: {
    s: [[/$/u, 'e'], [/eux$/u, 'euse'], [/eur$/u, 'euse'], [/if$/u, 'ive'], [/el$/u, 'elle'], [/en$/u, 'enne'], [/on$/u, 'onne'], [/er$/u, 'ère'], [/et$/u, 'ète'], [/et$/u, 'ette'], [/teur$/u, 'trice'], [/c$/u, 'che'], [/s$/u, 'sse'], [/il$/u, 'ille'], [/$/u, '']],
    p: [[/$/u, 'es'], [/eux$/u, 'euses'], [/eur$/u, 'euses'], [/if$/u, 'ives'], [/el$/u, 'elles'], [/en$/u, 'ennes'], [/on$/u, 'onnes'], [/er$/u, 'ères'], [/et$/u, 'ètes'], [/et$/u, 'ettes'], [/teur$/u, 'trices'], [/c$/u, 'ches'], [/s$/u, 'sses'], [/il$/u, 'illes'], [/$/u, 's']],
  },
};

/** Forme du même mot (même lemme) au genre et au nombre voulus, contrôlée par le lexique. */
export function inflect(view: View, form: string, keep: (a: Analysis) => boolean, gender: Gender, number: Num): string | undefined {
  const lemmas = new Set(view.analyses(form).filter(keep).map((a) => a.lemma));
  if (!lemmas.size) return undefined;
  const fits = (c: string): boolean => view.analyses(c).some((a) => keep(a) && lemmas.has(a.lemma) && hasGender(a, gender) && hasNumber(a, number));
  const bases = new Set([form]);
  for (const [re, to] of TO_BASE) if (re.test(form)) bases.add(form.replace(re, to));
  for (const base of bases) {
    for (const [re, to] of FROM_BASE[gender][number]) {
      if (!re.test(base)) continue;
      const c = base.replace(re, to);
      if (c !== form && c.length > 1 && fits(c)) return c;
    }
  }
  return undefined;
}

/** Du verbe conjugué (ou de l'infinitif en -er) à son participe : « choisit » → « choisi », « crée » → « créé ». */
const TO_PARTICIPLE: Array<[RegExp, string]> = [
  [/er$/u, 'é'], [/e$/u, 'é'], [/es$/u, 'é'], [/ent$/u, 'é'], [/èrent$/u, 'é'], [/a$/u, 'é'], [/ait$/u, 'é'], [/it$/u, 'i'], [/it$/u, 'is'], [/it$/u, 'it'], [/it$/u, 'ait'], [/ut$/u, 'u'], [/ut$/u, 'û'], [/ut$/u, 'us'], [/ît$/u, 'i'],
  [/int$/u, 'enu'], [/isit$/u, 'it'], [/dit$/u, 'du'], [/tit$/u, 'tu'], [/ignit$/u, 'int'], [/ivit$/u, 'it'], [/rit$/u, 'ert'],
];
export function participleOf(view: View, form: string): string | undefined {
  const lemmas = new Set(view.analyses(form).filter((a) => isVerb(a) && !pastParticiple(a)).map((a) => a.lemma));
  for (const [re, to] of TO_PARTICIPLE) {
    if (!re.test(form)) continue;
    const c = form.replace(re, to);
    if (view.analyses(c).some((a) => pastParticiple(a) && lemmas.has(a.lemma) && hasGender(a, 'm') && hasNumber(a, 's'))) return c;
  }
  return undefined;
}
