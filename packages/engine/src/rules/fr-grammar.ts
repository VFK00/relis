/**
 * Règles de grammaire française ajoutées après le stress test (fautes courantes non détectées) :
 * subjonctif après « il faut que », « a » au lieu de « à » après un participe ou un infinitif,
 * « si » + conditionnel, passé simple au lieu du participe, « plus meilleur ».
 * Chaque règle est volontairement étroite : mieux vaut un oubli qu'une fausse alerte.
 */
import type { Token } from '../text/tokenize.ts';
import { regexRule } from './patterns.ts';
import { analysesOf } from './morpho.ts';
import { adjacentWithSpace, lower, preserveCase, t, type Rule, type RuleContext, type RuleHit } from './types.ts';

type Person = '1s' | '2s' | '3s' | '1p' | '2p' | '3p';

const PERSON_OF: Record<string, Person> = {
  je: '1s', "j'": '1s', tu: '2s', il: '3s', elle: '3s', on: '3s', nous: '1p', vous: '2p', ils: '3p', elles: '3p',
};

/** Indicatif présent → subjonctif présent, par personne (verbes irréguliers les plus fréquents). */
const SUBJUNCTIVE: Record<string, Partial<Record<Person, string>>> = {
  // faire
  fais: { '1s': 'fasse', '2s': 'fasses' }, fait: { '3s': 'fasse' }, faisons: { '1p': 'fassions' }, faites: { '2p': 'fassiez' }, font: { '3p': 'fassent' },
  // être
  suis: { '1s': 'sois' }, es: { '2s': 'sois' }, est: { '3s': 'soit' }, sommes: { '1p': 'soyons' }, êtes: { '2p': 'soyez' }, sont: { '3p': 'soient' },
  // avoir
  ai: { '1s': 'aie' }, as: { '2s': 'aies' }, a: { '3s': 'ait' }, avons: { '1p': 'ayons' }, avez: { '2p': 'ayez' }, ont: { '3p': 'aient' },
  // aller
  vais: { '1s': 'aille' }, vas: { '2s': 'ailles' }, va: { '3s': 'aille' }, allons: { '1p': 'allions' }, allez: { '2p': 'alliez' }, vont: { '3p': 'aillent' },
  // pouvoir
  peux: { '1s': 'puisse', '2s': 'puisses' }, peut: { '3s': 'puisse' }, pouvons: { '1p': 'puissions' }, pouvez: { '2p': 'puissiez' }, peuvent: { '3p': 'puissent' },
  // savoir
  sais: { '1s': 'sache', '2s': 'saches' }, sait: { '3s': 'sache' }, savons: { '1p': 'sachions' }, savez: { '2p': 'sachiez' }, savent: { '3p': 'sachent' },
  // vouloir
  veux: { '1s': 'veuille', '2s': 'veuilles' }, veut: { '3s': 'veuille' }, voulons: { '1p': 'voulions' }, voulez: { '2p': 'vouliez' }, veulent: { '3p': 'veuillent' },
  // venir
  viens: { '1s': 'vienne', '2s': 'viennes' }, vient: { '3s': 'vienne' }, venons: { '1p': 'venions' }, venez: { '2p': 'veniez' },
  // prendre
  prends: { '1s': 'prenne', '2s': 'prennes' }, prend: { '3s': 'prenne' }, prenons: { '1p': 'prenions' }, prenez: { '2p': 'preniez' },
  // dire
  dis: { '1s': 'dise', '2s': 'dises' }, dit: { '3s': 'dise' }, disons: { '1p': 'disions' }, dites: { '2p': 'disiez' },
  // devoir
  dois: { '1s': 'doive', '2s': 'doives' }, doit: { '3s': 'doive' }, devons: { '1p': 'devions' }, devez: { '2p': 'deviez' }, doivent: { '3p': 'doivent' },
};

/** Mot qui précède « que » et impose le subjonctif. */
const SUBJ_TRIGGERS = new Set([
  'faut', 'fallait', 'faudra', 'faudrait', 'pour', 'afin', 'avant', 'bien', 'sans', 'veux', 'veut', 'voulons', 'voulez', 'veulent',
  'voudrais', 'voudrait', 'souhaite', 'souhaites', 'souhaitons', 'souhaitez', 'souhaitent', 'souhaiterais', 'aimerais', 'aimerait',
  'important', 'nécessaire', 'essentiel', 'indispensable', 'possible', 'urgent', 'normal', 'dommage', 'exige', 'exigent', 'ordonne', 'demande',
]);

const next = (tokens: Token[], i: number): Token | undefined => tokens[i + 1];

/** Deux mots qui se suivent : séparés par des espaces, ou collés par élision (« j'aurais »). */
const joined = (ctx: RuleContext, a: Token, b: Token): boolean => adjacentWithSpace(ctx, a, b) || (Boolean(a.elided) && a.end === b.start);

export const subjunctiveRule: Rule = {
  id: 'FR_SUBJONCTIF',
  description: { fr: 'Subjonctif après « il faut que », « pour que », « bien que »…', en: 'French: subjunctive expected' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 1; i + 2 < tokens.length; i++) {
      const que = tokens[i]!;
      const q = lower(que);
      if (q !== 'que' && q !== "qu'") continue;
      const trigger = lower(tokens[i - 1]);
      if (!SUBJ_TRIGGERS.has(trigger)) continue;
      // « bien que » concessif seulement en tête de proposition : « je sais bien que tu fais » est juste.
      if (trigger === 'bien' && i >= 2 && tokens[i - 2]!.kind === 'word') continue;
      const pronoun = next(tokens, i)!;
      const person = PERSON_OF[lower(pronoun)];
      if (!person) continue;
      let j = i + 2;
      // Négation ou pronom complément entre le sujet et le verbe : « que tu ne fais », « que tu le fais ».
      while (j < tokens.length && ['ne', "n'", 'le', 'la', 'les', "l'", 'me', "m'", 'te', "t'", 'se', "s'", 'lui', 'leur', 'y', 'en', 'nous', 'vous'].includes(lower(tokens[j])) && j < i + 5) j++;
      const verb = tokens[j];
      if (!verb || verb.kind !== 'word') continue;
      const form = SUBJUNCTIVE[lower(verb)]?.[person];
      if (!form || !joined(ctx, tokens[j - 1]!, verb)) continue;
      hits.push({
        offset: verb.start,
        length: verb.end - verb.start,
        message: t({ fr: 'Après « {t} que », le verbe se met au subjonctif : « {s} ».', en: 'Subjunctive expected: “{s}”.' }, ctx.base, { t: tokens[i - 1]!.text, s: form }),
        shortMessage: t({ fr: 'Subjonctif', en: 'Subjunctive' }, ctx.base),
        replacements: [preserveCase(verb.text, form)],
        safe: true,
      });
    }
    return hits;
  },
};

const AUXILIARIES = new Set(['a', 'suis', 'es', 'est', 'sommes', 'êtes', 'sont', 'étais', 'était', 'étions', 'étiez', 'étaient', 'été', 'ai', 'as', 'avons', 'avez', 'ont', 'avais', 'avait', 'avions', 'aviez', 'avaient', 'serai', 'sera', 'seront', 'soit', 'sois', 'fut']);
const MODALS = new Set(['vais', 'vas', 'va', 'allons', 'allez', 'vont', 'allait', 'veux', 'veut', 'voulons', 'voulez', 'veulent', 'voudrais', 'voudrait', 'peux', 'peut', 'pouvons', 'pouvez', 'peuvent', 'pourrais', 'pourrait', 'dois', 'doit', 'devons', 'devez', 'doivent', 'devrais', 'devrait', 'faut', 'fallait', 'faudra', 'faudrait', 'aime', 'aimes', 'aimerais', 'préfère', 'préfères', 'compte', 'comptes', 'pense', 'penses', 'espère', 'espères', 'sais', 'sait', 'souhaite', 'souhaites', 'adore', 'adores', 'aimait']);
const DETERMINERS = new Set(['la', 'le', 'les', "l'", 'un', 'une', 'des', 'ce', 'cet', 'cette', 'ces', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'son', 'sa', 'ses', 'notre', 'nos', 'votre', 'vos', 'leur', 'leurs', 'midi', 'minuit', 'demain', 'nouveau', 'peine', 'chaque', 'plusieurs', 'quelques', 'tout', 'toute', 'tous', 'toutes']);

/** Participe passé en -é(e)(s) ou infinitif en -er/-ir/-re (forme seule, sans vérification de dictionnaire). */
const PARTICIPLE = /^\p{L}{2,}(?:é|ée|és|ées|i|ie|is|ies|u|ue|us|ues)$/u;
const INFINITIVE = /^\p{L}{2,}(?:er|ir|re|oir)$/u;

export const prepositionARule: Rule = {
  id: 'FR_A_PREPOSITION',
  description: { fr: '« a » au lieu de la préposition « à » (« je suis allé a la plage »)', en: 'French: “à” expected' },
  category: 'CONFUSED_WORDS',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 2; i + 1 < tokens.length; i++) {
      const a = tokens[i]!;
      if (a.text !== 'a' && a.text !== 'A') continue;
      const after = tokens[i + 1]!;
      const afterWord = lower(after);
      const capitalized = after.kind === 'word' && after.text.charAt(0) !== after.text.charAt(0).toLowerCase() && i + 1 > 0;
      if (!(DETERMINERS.has(afterWord) || after.kind === 'number' || capitalized)) continue;
      const verb = tokens[i - 1]!;
      const before = lower(tokens[i - 2]);
      const v = lower(verb);
      if (verb.kind !== 'word' || !adjacentWithSpace(ctx, verb, a) || !adjacentWithSpace(ctx, a, after)) continue;
      // « je suis allé a la plage », « la réunion est reportée a une date » : auxiliaire + participe.
      const participle = AUXILIARIES.has(before) && PARTICIPLE.test(v);
      // « je vais aller a la plage » : verbe conjugué + infinitif.
      const infinitive = MODALS.has(before) && INFINITIVE.test(v);
      if (!participle && !infinitive) continue;
      hits.push({
        offset: a.start,
        length: a.end - a.start,
        message: t({ fr: 'Ici, « a » (verbe avoir) ne convient pas : il faut la préposition « à ».', en: 'Use the preposition “à”.' }, ctx.base),
        shortMessage: t({ fr: 'Confusion a/à', en: 'a/à' }, ctx.base),
        replacements: [a.text === 'A' ? 'À' : 'à'],
        safe: true,
      });
    }
    return hits;
  },
};

/** « si » + conditionnel → imparfait (« si j'aurais su » → « si j'avais su »). */
const CONDITIONAL_TO_IMPERFECT: Record<string, string> = {
  aurais: 'avais', aurait: 'avait', aurions: 'avions', auriez: 'aviez', auraient: 'avaient',
  serais: 'étais', serait: 'était', serions: 'étions', seriez: 'étiez', seraient: 'étaient',
  pourrais: 'pouvais', pourrait: 'pouvait', voudrais: 'voulais', voudrait: 'voulait', saurais: 'savais', saurait: 'savait',
  ferais: 'faisais', ferait: 'faisait', irais: 'allais', irait: 'allait', devrais: 'devais', devrait: 'devait',
};

const INDIRECT_LEMMAS = new Set(['savoir', 'demander', 'ignorer', 'dire', 'voir', 'chercher', 'comprendre', 'vérifier', 'dépendre', 'deviner', 'examiner', 'juger', 'décider', 'interroger', 'douter', 'préciser', 'indiquer', 'regarder', 'choix', 'question', 'incertitude', 'doute', 'essayer', 'tester', 'évaluer', 'hésiter', 'informer', 'renseigner', 'découvrir', 'apprendre']);
function indirectQuestion(ctx: RuleContext, siIndex: number): boolean {
  const tokens = ctx.significant;
  for (let k = siIndex - 1; k >= 0 && k >= siIndex - 7; k--) {
    const tok = tokens[k]!;
    if (tok.kind === 'punct' && /[.;:!?]/.test(tok.text)) return false;
    if (tok.kind !== 'word') continue;
    if (ctx.lexicon && analysesOf(ctx.lexicon, tok.text).some((a) => INDIRECT_LEMMAS.has(a.lemma))) return true;
  }
  return false;
}

export const siConditionalRule: Rule = {
  id: 'FR_SI_CONDITIONNEL',
  description: { fr: '« Si » suivi du conditionnel (« si j’aurais »)', en: 'French: no conditional after “si”' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx: RuleContext) {
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 0; i + 1 < tokens.length; i++) {
      const si = lower(tokens[i]);
      let subject: Token | undefined;
      if (si === 'si' && PERSON_OF[lower(tokens[i + 1])]) subject = tokens[i + 1];
      else if (si === "s'" && ['il', 'ils'].includes(lower(tokens[i + 1]))) subject = tokens[i + 1];
      if (!subject) continue;
      const verb = tokens[i + 2];
      const imperfect = verb ? CONDITIONAL_TO_IMPERFECT[lower(verb)] : undefined;
      if (!verb || !imperfect || !joined(ctx, subject, verb)) continue;
      // Interrogation indirecte (« il m'a demandé si je serais prêt », « je ne sais pas s'il aurait ») :
      // le conditionnel y est correct.
      if (indirectQuestion(ctx, i)) continue;
      hits.push({
        offset: verb.start,
        length: verb.end - verb.start,
        message: t({ fr: 'Après « si » de condition, on emploie l’imparfait, pas le conditionnel : « {r} ».', en: 'Use the imperfect after “si”: “{r}”.' }, ctx.base, { r: imperfect }),
        shortMessage: t({ fr: 'Si + conditionnel', en: 'Si + conditional' }, ctx.base),
        replacements: [preserveCase(verb.text, imperfect)],
        safe: true,
      });
    }
    return hits;
  },
};

/** Passé simple en -it à la place du participe en -i après un auxiliaire (« il est partit »). */
const PASSE_SIMPLE_IT = new Set(['partit', 'sortit', 'finit', 'choisit', 'réussit', 'grandit', 'servit', 'repartit', 'ressortit', 'vieillit', 'guérit', 'réagit', 'agit', 'dormit', 'mentit', 'sentit', 'subit', 'fournit', 'remplit', 'bâtit', 'saisit', 'trahit', 'punit', 'nourrit', 'obéit', 'réfléchit', 'applaudit', 'rougit', 'grossit', 'maigrit']);
const AUX_FOR_PARTICIPLE = new Set(['est', 'suis', 'es', 'sommes', 'êtes', 'sont', 'était', 'étais', 'étaient', 'ai', 'as', 'a', 'avons', 'avez', 'ont', 'avait', 'avais', 'avaient', 'été', 'eu']);

export const participleItRule: Rule = {
  id: 'FR_PARTICIPE_IT',
  description: { fr: 'Participe passé en -i écrit en -it (« il est partit »)', en: 'French: past participle in -i' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 1; i < tokens.length; i++) {
      const word = tokens[i]!;
      if (word.kind !== 'word' || !PASSE_SIMPLE_IT.has(lower(word))) continue;
      const aux = tokens[i - 1]!;
      if (!AUX_FOR_PARTICIPLE.has(lower(aux)) || !adjacentWithSpace(ctx, aux, word)) continue;
      const participle = word.text.slice(0, -1);
      hits.push({
        offset: word.start,
        length: word.end - word.start,
        message: t({ fr: 'Après l’auxiliaire, c’est le participe passé « {p} » (sans t).', en: 'Past participle expected: “{p}”.' }, ctx.base, { p: participle }),
        shortMessage: t({ fr: 'Participe passé', en: 'Past participle' }, ctx.base),
        replacements: [participle],
        safe: true,
      });
    }
    return hits;
  },
};

export const comparativeRule = regexRule({
  id: 'FR_PLUS_MEILLEUR',
  description: { fr: '« plus meilleur », « plus pire »', en: 'French: double comparative' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  patterns: [
    {
      subId: 'PLUS_MEILLEUR',
      source: String.raw`plus\s+(meilleure?s?|pires?|moindres?)`,
      replacements: ['$1'],
      message: { fr: '« {m} » : « meilleur » (ou « pire ») est déjà un comparatif ; « plus » est de trop.', en: 'Double comparative.' },
      short: { fr: 'Comparatif', en: 'Comparative' },
      safe: true,
    },
  ],
});

export const FRENCH_GRAMMAR_RULES: Rule[] = [subjunctiveRule, prepositionARule, siConditionalRule, participleItRule, comparativeRule];
