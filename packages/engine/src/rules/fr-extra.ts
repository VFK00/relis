/**
 * Règles françaises, deuxième lot : accord du verbe avec le pronom sujet, « ne » oublié,
 * infinitif attendu, homophones (son/sont, et/est, peu/peut, censé/sensé…), locutions,
 * anglicismes et typographie. Même principe que fr-grammar.ts : chaque règle est étroite,
 * mieux vaut un oubli qu'une fausse alerte.
 */
import type { Token } from '../text/tokenize.ts';
import { startsWithVowelSound } from './fr-phonetics.ts';
import { analysesOf, verbAgrees } from './morpho.ts';
import { regexRule, words, type RegexPattern, type WordPattern } from './patterns.ts';
import { adjacentWithSpace, lower, t, type Rule, type RuleContext, type RuleHit } from './types.ts';

type Person = '1s' | '2s' | '3s' | '3p';

const SUBJECT_PERSON: Record<string, Person> = {
  je: '1s', "j'": '1s', tu: '2s', il: '3s', elle: '3s', on: '3s', ça: '3s', cela: '3s', ils: '3p', elles: '3p',
};

/** Pronoms compléments et négation, entre le sujet et le verbe (« je ne le vois », « il y a »). */
const CLITICS = new Set(['ne', "n'", 'me', "m'", 'te', "t'", 'se', "s'", 'le', 'la', 'les', "l'", 'lui', 'leur', 'y', 'en', 'nous', 'vous']);

/** Après « et », « ou », « ni », le pronom fait partie d'un sujet multiple (« lui et elle mangent »). */
const COORDINATION = new Set(['et', 'ou', 'ni']);
/** « avec elle », « pour elles » : pronom tonique, pas sujet. */
const PREPOSITIONS = new Set(['avec', 'pour', 'chez', 'sans', 'à', 'de', "d'", 'contre', 'entre', 'sur', 'sous', 'vers', 'par', 'envers', 'selon', 'derrière', 'devant', 'après', 'avant']);

/** Deux mots qui se suivent : séparés par des espaces, ou collés par élision (« j'aime »). */
const joined = (ctx: RuleContext, a: Token, b: Token): boolean => adjacentWithSpace(ctx, a, b) || (Boolean(a.elided) && a.end === b.start);

const withApostrophe = (value: string, apostrophe: "'" | '’'): string => (apostrophe === '’' ? value.replace(/'/g, '’') : value);

/* ------------------------------------------------------------------------------------------ */
/* Accord du verbe avec le pronom sujet (« tu peut », « il viens », « ils mange »)              */
/* ------------------------------------------------------------------------------------------ */

/** Forme fautive → forme juste, par personne (verbes irréguliers et fréquents). */
const IRREGULAR: Record<Person, Record<string, string[]>> = {
  '1s': {
    peut: ['peux'], veut: ['veux'], fait: ['fais'], dit: ['dis'], sait: ['sais'], va: ['vais'], vas: ['vais'], doit: ['dois'], prend: ['prends'],
    vient: ['viens'], voit: ['vois'], croit: ['crois'], met: ['mets'], comprend: ['comprends'], répond: ['réponds'], attend: ['attends'],
    entend: ['entends'], vend: ['vends'], perd: ['perds'], rend: ['rends'], apprend: ['apprends'], descend: ['descends'], est: ['suis'], es: ['suis'],
    connait: ['connais'], connaît: ['connais'], part: ['pars'], sort: ['sors'], dort: ['dors'], écrit: ['écris'], lit: ['lis'], vit: ['vis'],
    suit: ['suis'], boit: ['bois'], reçoit: ['reçois'], ont: ['ai'], sont: ['suis'], peuvent: ['peux'], veulent: ['veux'], font: ['fais'], vont: ['vais'],
  },
  '2s': {
    peut: ['peux'], veut: ['veux'], fait: ['fais'], dit: ['dis'], sait: ['sais'], va: ['vas'], vais: ['vas'], doit: ['dois'], prend: ['prends'],
    vient: ['viens'], voit: ['vois'], croit: ['crois'], met: ['mets'], comprend: ['comprends'], répond: ['réponds'], attend: ['attends'],
    entend: ['entends'], vend: ['vends'], perd: ['perds'], rend: ['rends'], apprend: ['apprends'], descend: ['descends'], est: ['es'], suis: ['es'],
    a: ['as'], ai: ['as'], connait: ['connais'], connaît: ['connais'], part: ['pars'], sort: ['sors'], dort: ['dors'], écrit: ['écris'], lit: ['lis'],
    vit: ['vis'], boit: ['bois'], reçoit: ['reçois'], ont: ['as'], sont: ['es'], peuvent: ['peux'], veulent: ['veux'], font: ['fais'], vont: ['vas'],
  },
  '3s': {
    peux: ['peut'], veux: ['veut'], fais: ['fait'], dis: ['dit'], sais: ['sait'], vas: ['va'], vais: ['va'], dois: ['doit'], prends: ['prend'],
    viens: ['vient'], vois: ['voit'], crois: ['croit'], mets: ['met'], comprends: ['comprend'], réponds: ['répond'], attends: ['attend'],
    entends: ['entend'], vends: ['vend'], perds: ['perd'], rends: ['rend'], apprends: ['apprend'], descends: ['descend'], es: ['est'], suis: ['est', 'suit'],
    as: ['a'], ai: ['a'], connais: ['connaît'], pars: ['part'], sors: ['sort'], dors: ['dort'], écris: ['écrit'], lis: ['lit'], vis: ['vit'],
    bois: ['boit'], reçois: ['reçoit'], ont: ['a'], sont: ['est'], peuvent: ['peut'], veulent: ['veut'], font: ['fait'], vont: ['va'],
    doivent: ['doit'], savent: ['sait'], prennent: ['prend'], viennent: ['vient'], disent: ['dit'],
  },
  '3p': {
    a: ['ont'], est: ['sont'], va: ['vont'], fait: ['font'], peut: ['peuvent'], veut: ['veulent'], sait: ['savent'], doit: ['doivent'],
    prend: ['prennent'], vient: ['viennent'], voit: ['voient'], dit: ['disent'], met: ['mettent'], peux: ['peuvent'], veux: ['veulent'],
    fais: ['font'], vais: ['vont'], vas: ['vont'], viens: ['viennent'], prends: ['prennent'], comprend: ['comprennent'], connait: ['connaissent'],
    connaît: ['connaissent'], croit: ['croient'], part: ['partent'], sort: ['sortent'], dort: ['dorment'], écrit: ['écrivent'], lit: ['lisent'],
    vit: ['vivent'], boit: ['boivent'], attend: ['attendent'], entend: ['entendent'], répond: ['répondent'], perd: ['perdent'], rend: ['rendent'],
  },
};

/** Mots en -e/-es/-ent qui ne sont pas des verbes conjugués après un pronom (adverbes, mots outils). */
const NOT_VERBS = new Set(['comme', 'entre', 'contre', 'même', 'mêmes', 'autre', 'autres', 'quelque', 'presque', 'ensemble', 'souvent', 'lentement', 'vraiment', 'seulement', 'notamment', 'pourtant', 'tellement', 'justement', 'exactement', 'évidemment', 'simplement', 'certes', 'jusque', 'puisque', 'lorsque']);

/**
 * Formes en -ent qui sont déjà des 3es personnes du singulier : venir et tenir (« il convient »,
 * « il appartient »), mentir, sentir et leurs composés, se repentir.
 */
const THIRD_SINGULAR_ENT = /(?:[vt]ient|^(?:dé)?ment|^(?:re|con|pres|res)?sent|^repent)$/;

/** Correction d'un verbe du 1er groupe mal conjugué (contrôlée par le dictionnaire). */
function regularFix(verb: string, person: Person, isWord: (w: string) => boolean): string | null {
  if (NOT_VERBS.has(verb) || [...verb].length < 4) return null;
  // Radical en -e (« mange ») dont l'infinitif « manger » existe.
  const fromStem = (stem: string): string | null => (stem.endsWith('e') && isWord(stem) && isWord(stem + 'r') ? stem : null);
  if (person === '1s' || person === '3s') {
    if (verb.endsWith('es') && !verb.endsWith('ées')) return fromStem(verb.slice(0, -1));
    // « il convient », « il ment », « il sent », « il se repent » : déjà des 3e personnes du singulier.
    if (verb.endsWith('ent') && [...verb].length >= 6 && !THIRD_SINGULAR_ENT.test(verb)) return fromStem(verb.slice(0, -2));
    return null;
  }
  if (person === '2s') {
    if (verb.endsWith('ent') && [...verb].length >= 6 && !THIRD_SINGULAR_ENT.test(verb)) {
      const stem = fromStem(verb.slice(0, -2));
      return stem ? stem + 's' : null;
    }
    if (verb.endsWith('e') && !verb.endsWith('ée')) {
      const stem = fromStem(verb);
      return stem ? stem + 's' : null;
    }
    return null;
  }
  // 3e personne du pluriel.
  if (verb.endsWith('es') && !verb.endsWith('ées')) {
    const stem = fromStem(verb.slice(0, -1));
    return stem ? stem + 'nt' : null;
  }
  if (verb.endsWith('e') && !verb.endsWith('ée')) {
    const stem = fromStem(verb);
    return stem ? stem + 'nt' : null;
  }
  return null;
}

const PERSON_NUMBER: Record<Person, [1 | 2 | 3, 's' | 'p']> = { '1s': [1, 's'], '2s': [2, 's'], '3s': [3, 's'], '3p': [3, 'p'] };

const PERSON_LABEL: Record<Person, string> = { '1s': 'je', '2s': 'tu', '3s': 'il, elle, on', '3p': 'ils, elles' };

export const subjectVerbAgreementRule: Rule = {
  id: 'FR_ACCORD_SUJET_VERBE',
  description: { fr: 'Accord du verbe avec le pronom sujet (« tu peux », « il vient », « ils mangent »)', en: 'French: subject-verb agreement' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    const speller = ctx.speller;
    const isWord = (w: string) => Boolean(speller?.isCorrect(w));
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 0; i < tokens.length; i++) {
      const subject = tokens[i]!;
      if (subject.kind !== 'word') continue;
      const person = SUBJECT_PERSON[lower(subject)];
      if (!person) continue;
      const previous = tokens[i - 1];
      const p = lower(previous);
      if (previous?.kind === 'word' && (COORDINATION.has(p) || CLITICS.has(p) || SUBJECT_PERSON[p])) continue;
      if ((lower(subject) === 'elle' || lower(subject) === 'elles') && previous?.kind === 'word' && PREPOSITIONS.has(p)) continue;
      // « ça » et « cela » sont souvent compléments (« je fais ça ») : seulement en tête de phrase.
      if ((lower(subject) === 'ça' || lower(subject) === 'cela') && previous && previous.kind === 'word') continue;
      let j = i + 1;
      while (j < tokens.length && j - i <= 3 && tokens[j]!.kind === 'word' && CLITICS.has(lower(tokens[j])) && joined(ctx, tokens[j - 1]!, tokens[j]!)) j++;
      const verb = tokens[j];
      if (!verb || verb.kind !== 'word' || verb.elided || !joined(ctx, tokens[j - 1]!, verb)) continue;
      // Inversion ou composé (« peut-il », « elle-même ») : pas un verbe isolé.
      if (verb.text.includes('-') || ctx.text[verb.end] === '-') continue;
      const v = verb.text;
      if (v !== v.toLowerCase()) continue;
      const irregular = Object.hasOwn(IRREGULAR[person], v) ? IRREGULAR[person][v] : undefined;
      const replacements = irregular ?? (speller ? [regularFix(v, person, isWord)].filter((r): r is string => r !== null) : []);
      if (replacements.length === 0) continue;
      // Le lexique connaît cette forme à cette personne (« il convient », « elle sent ») : pas de faute.
      if (verbAgrees(ctx.lexicon, v, PERSON_NUMBER[person][0], PERSON_NUMBER[person][1])) continue;
      hits.push({
        offset: verb.start,
        length: verb.end - verb.start,
        message: t({ fr: 'Accord avec le sujet « {s} » : le verbe s’écrit « {r} ».', en: 'Subject-verb agreement: “{r}”.' }, ctx.base, { s: subject.text, r: replacements[0]! }),
        shortMessage: t({ fr: 'Accord du verbe', en: 'Agreement' }, ctx.base),
        replacements,
        safe: irregular !== undefined && replacements.length === 1,
      });
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Négation sans « ne » (« je sais pas », « on a rien », « c'est pas »)                         */
/* ------------------------------------------------------------------------------------------ */
const NEGATION_SUBJECTS = new Set(['je', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'ça', 'cela', "c'"]);
const NEGATIONS = new Set(['pas', 'jamais', 'rien', 'personne', 'guère', 'aucun', 'aucune']);
const NOT_A_VERB = new Set(['et', 'ou', 'mais', 'donc', 'qui', 'que', "qu'", 'aussi', 'non', 'oui', 'très', 'trop', 'bien', 'si', 'comme', 'même', 'seul', 'seule', 'tous', 'toutes', 'tout']);

export const missingNeRule: Rule = {
  id: 'FR_NEGATION_NE',
  description: { fr: 'Négation sans « ne » (« je ne sais pas »)', en: 'French: missing “ne” in negation' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 0; i < tokens.length; i++) {
      const subject = tokens[i]!;
      const s = lower(subject);
      if (subject.kind !== 'word' || !NEGATION_SUBJECTS.has(s)) continue;
      const previous = tokens[i - 1];
      const p = lower(previous);
      if (previous?.kind === 'word' && (CLITICS.has(p) || NEGATION_SUBJECTS.has(p) || PREPOSITIONS.has(p) || p === 'que' || p === "qu'")) continue;
      if ((s === 'ça' || s === 'cela') && previous?.kind === 'word') continue;
      if ((s === 'nous' || s === 'vous') && previous?.kind === 'word') continue;
      // « ni elles à aucun piège » : « ni » porte déjà la négation.
      if (p === 'ni') continue;
      let j = i + 1;
      while (j < tokens.length && j - i <= 3 && tokens[j]!.kind === 'word' && CLITICS.has(lower(tokens[j])) && joined(ctx, tokens[j - 1]!, tokens[j]!)) {
        if (lower(tokens[j]) === 'ne' || lower(tokens[j]) === "n'") break;
        j++;
      }
      const first = tokens[i + 1];
      const verb = tokens[j];
      const negation = tokens[j + 1];
      if (!first || !verb || !negation || verb.kind !== 'word' || negation.kind !== 'word') continue;
      if (lower(first) === 'ne' || lower(first) === "n'" || lower(verb) === 'ne' || lower(verb) === "n'") continue;
      if (!joined(ctx, subject, first) || !joined(ctx, tokens[j - 1]!, verb) || !adjacentWithSpace(ctx, verb, negation)) continue;
      const v = lower(verb);
      if (NOT_A_VERB.has(v) || verb.text !== verb.text.toLowerCase() || verb.text.includes('-')) continue;
      if (ctx.lexicon && !analysesOf(ctx.lexicon, verb.text).some((a) => a.pos === 'verb' || a.pos === 'auxiliary')) continue;
      const n = lower(negation);
      if (!NEGATIONS.has(n)) continue;
      const after = lower(tokens[j + 2]);
      // « pas mal de », « pas à pas » : pas une négation.
      if (n === 'pas' && (after === 'mal' || after === 'à')) continue;
      // « comment il pourrait jamais sortir », « si tu as jamais fait » : « jamais » au sens de « un jour ».
      if (n === 'jamais' && /\b(?:si|comment|plus|moins|sans|avant|que|qu|où|quand)\b[^.!?]*$/iu.test(ctx.text.slice(0, subject.start))) continue;
      let offset: number;
      let length: number;
      let replacement: string;
      if (s === "c'") {
        // « c'est pas » → « ce n'est pas »
        offset = subject.start;
        length = verb.end - subject.start;
        replacement = `${subject.text.charAt(0) === 'C' ? 'Ce' : 'ce'} n'${verb.text}`;
      } else {
        offset = first.start;
        length = first.end - first.start;
        replacement = startsWithVowelSound(first.text) ? `n'${first.text}` : `ne ${first.text}`;
      }
      hits.push({
        offset,
        length,
        message: t({ fr: 'À l’écrit, la négation se construit avec « ne » : « {r} {n} ».', en: 'Written French negation needs “ne”.' }, ctx.base, {
          r: withApostrophe(replacement, ctx.apostrophe),
          n: negation.text,
        }),
        shortMessage: t({ fr: 'Négation', en: 'Negation' }, ctx.base),
        replacements: [withApostrophe(replacement, ctx.apostrophe)],
        // Omission souvent voulue (dialogue, registre familier) : un clic, pas « Tout corriger ».
        confident: false,
      });
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Infinitif attendu (« pour mangé », « il faut allez », « je vais mangé »)                     */
/* ------------------------------------------------------------------------------------------ */
const INFINITIVE_TRIGGERS = new Set([
  'pour', 'faut', 'fallait', 'faudra', 'faudrait', 'doit', 'dois', 'doivent', 'devait', 'devais', 'devrait', 'devrais', 'devons', 'devez',
  'peut', 'peux', 'peuvent', 'pouvait', 'pouvais', 'pourrait', 'pourrais', 'pourriez', 'pouvons', 'pouvez',
  'veux', 'veut', 'veulent', 'voulait', 'voulais', 'voudrais', 'voudrait', 'voulons', 'voulez', 'vais', 'va', 'vas', 'allons', 'allez', 'vont',
  'allait', 'allais', 'sait', 'sais', 'savent', 'préfère', 'préfères', 'préfèrent', 'souhaite', 'souhaites', 'ose', 'oses',
]);
/** Mots en -ez ou -é qui ne sont pas des formes verbales (« pour chez moi »). */
const NOT_PARTICIPLES = new Set(['chez', 'assez', 'nez', 'rez']);
/** Verbes suivis de « à » + infinitif (« commencer à manger »). */
const A_TRIGGERS = new Set(['commence', 'commences', 'commencent', 'commencé', 'commencer', 'continue', 'continues', 'continuent', 'continuer', 'apprend', 'apprends', 'apprendre', 'aide', 'aider', 'réussi', 'réussir', 'arrive', 'arrives', 'arriver', 'hésite', 'hésiter', 'cherche', 'chercher', 'prêt', 'prête', 'prêts', 'prêtes', 'facile', 'difficile']);
/** Verbes et noms suivis de « de » + infinitif (« essayer de manger »). */
const DE_TRIGGERS = new Set(['essaie', 'essaies', 'essaye', 'essayer', 'essayé', 'décidé', 'décide', 'décider', 'arrête', 'arrêter', 'arrêté', 'fini', 'finir', 'oublié', 'oublie', 'oublier', 'tente', 'tenter', 'vient', 'viens', 'venait', 'venir', 'besoin', 'envie', 'peur', 'permet', 'permettre', 'refuse', 'refuser', 'accepte', 'accepter', 'évite', 'éviter']);
/** Pronoms compléments qui ne peuvent pas être des articles (« pour nous aider », mais pas « pour le marché »). */
const OBJECT_CLITICS = new Set(['me', "m'", 'te', "t'", 'se', "s'", 'nous', 'vous', 'lui', 'y', 'en']);
const INFINITIVE_ADVERBS = new Set(['pas', 'plus', 'jamais', 'bien', 'mieux', 'tout', 'toujours', 'encore', 'vraiment', 'déjà', 'rien', 'vite', 'enfin', 'aussi']);

export const infinitiveRule: Rule = {
  id: 'FR_INFINITIF',
  description: { fr: 'Infinitif après une préposition ou un verbe (« pour manger », « il faut aller »)', en: 'French: infinitive expected' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    const speller = ctx.speller;
    if (!speller) return [];
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 0; i < tokens.length; i++) {
      const trigger = tokens[i]!;
      if (trigger.kind !== 'word') continue;
      const tr = lower(trigger);
      let j = i + 1;
      if (tr === 'à' || tr === 'de' || tr === "d'") {
        const before = tokens[i - 1];
        if (!before || before.kind !== 'word' || !joined(ctx, before, trigger)) continue;
        const b = lower(before);
        if (!(tr === 'à' ? A_TRIGGERS : DE_TRIGGERS).has(b)) continue;
        if (tr === 'de' && b === 'peur') continue;
      } else if (!INFINITIVE_TRIGGERS.has(tr)) continue;
      while (j < tokens.length && j - i <= 3 && tokens[j]!.kind === 'word' && (INFINITIVE_ADVERBS.has(lower(tokens[j])) || OBJECT_CLITICS.has(lower(tokens[j])))) j++;
      const word = tokens[j];
      if (!word || word.kind !== 'word' || word.elided || !joined(ctx, tokens[j - 1]!, word)) continue;
      const w = word.text;
      if (w !== w.toLowerCase() || [...w].length < 4) continue;
      if (NOT_PARTICIPLES.has(w)) continue;
      const m = /^(.+?)(é|ée|és|ées|ez)$/u.exec(w);
      if (!m) continue;
      // « parking pour employés » : participe pluriel employé comme nom.
      if (tr === 'pour' && (m[2] === 'és' || m[2] === 'ées')) continue;
      const infinitive = `${m[1]}er`;
      if (!speller.isCorrect(infinitive) || !speller.isCorrect(w)) continue;
      // « pour » + participe adjectif (« pour fatigué qu'il soit ») : rare, mais on l'épargne avec « qu' » après.
      const after = lower(tokens[j + 1]);
      if (after === "qu'" || after === 'que') continue;
      // « pour toujours délivrée. », « passait pour assuré, », « se sait condamné. » : attribut en fin de
      // proposition ; « souhaite marquée par » : passif. Seuls les modaux gardent l'alerte.
      const nextTok = tokens[j + 1];
      const MODAL = /^(?:fa(?:ut|llait|udra|udrait)|d(?:oi|ev|evr)\p{L}*|p(?:eu|ouv|ourr)\p{L}*|v(?:eu|oul|oudr)\p{L}*|vais|va|vas|allons|allez|vont|allai[ts])$/u;
      if (INFINITIVE_TRIGGERS.has(tr) && !MODAL.test(tr) && (!nextTok || nextTok.kind === 'punct' || after === 'par')) continue;
      hits.push({
        offset: word.start,
        length: word.end - word.start,
        message: t({ fr: 'Après « {t} », le verbe se met à l’infinitif : « {r} ».', en: 'Use the infinitive “{r}”.' }, ctx.base, { t: trigger.text, r: infinitive }),
        shortMessage: t({ fr: 'Infinitif', en: 'Infinitive' }, ctx.base),
        replacements: [infinitive],
      });
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Homophones et confusions (ajoutés à FR_CONFUSION)                                            */
/* ------------------------------------------------------------------------------------------ */
const isPunctOrEnd = (token: Token | undefined) => !token || token.kind === 'punct';
const INFINITIVES_AFTER_DU = words(
  'partir', 'faire', 'aller', 'être', 'avoir', 'venir', 'prendre', 'dire', 'voir', 'attendre', 'rester', 'travailler', 'payer', 'changer', 'annuler',
  'rentrer', 'quitter', 'refaire', 'recommencer', 'arrêter', 'appeler', 'demander', 'choisir', 'finir', 'courir', 'revenir', 'sortir', 'laisser',
  'mettre', 'admettre', 'reconnaître', 'renoncer', 'abandonner', 'accepter', 'vendre', 'utiliser', 'expliquer', 'oublier', 'se', "s'", 'me', "m'",
  'te', "t'", 'le', 'la', 'les', "l'", 'lui', 'leur', 'y', 'en', 'passer', 'rater', 'manquer', 'courir', 'repartir', 'déménager', 'reporter',
);
const VOIR_TRIGGERS = words('pour', 'va', 'vais', 'vas', 'aller', 'allons', 'allez', 'peux', 'peut', 'pouvez', 'pouvons', 'veux', 'veut', 'voulez', 'venir', 'viens', 'vient', 'venez', 'faut', 'fallait', 'dois', 'doit', 'devez', 'faire', 'fais', 'fait');

/** Une variante par forme (« sensé » → « censé », « sensée » → « censée »…). */
function forms(subId: string, pairs: Array<[string, string]>, base: Omit<WordPattern, 'subId' | 'words' | 'replacements'> & { rest: ReadonlyArray<ReadonlySet<string>>; lead?: ReadonlyArray<ReadonlySet<string>> }): WordPattern[] {
  const { rest, lead = [], ...common } = base;
  return pairs.map(([wrong, right]) => ({ ...common, subId, words: [...lead, words(wrong), ...rest], replacements: [right] }));
}

export const EXTRA_CONFUSIONS: WordPattern[] = [
  {
    subId: 'IL_Y_A',
    words: [words('il'), words('y'), words('à')],
    replace: [2, 2],
    replacements: ['a'],
    message: { fr: 'Dans « il y a », « a » est le verbe avoir : pas d’accent.', en: 'Write “il y a”.' },
    short: { fr: 'Confusion a/à', en: 'a/à' },
    safe: true,
  },
  {
    subId: 'IL_SE',
    words: [words('il', 'elle', 'on', 'ils', 'elles'), words('ce')],
    replace: [1, 1],
    replacements: ['se'],
    message: { fr: 'Devant un verbe, le pronom réfléchi s’écrit « se » (« il se lève »).', en: 'Use the reflexive pronoun “se”.' },
    short: { fr: 'Confusion ce/se', en: 'ce/se' },
    // « devant elle ce désir », « chez elle ce jour-là » : « elle » complément, « ce » déterminant.
    when: (ctx, _m, before, after) => after?.kind === 'word' && !(before?.kind === 'word' && ['et', 'ou', 'à', 'de', 'pour', 'avec', 'en', 'sur', 'sous', 'chez', 'devant', 'derrière', 'contre', 'entre', 'vers', 'par', 'sans', 'malgré', 'après', 'avant', 'selon', 'envers', 'parmi', "d'"].includes(lower(before)))
      && !/^\p{Lu}/u.test(after.text) && (!ctx.lexicon || analysesOf(ctx.lexicon, after.text).some((a) => a.pos === 'verb' || a.pos === 'auxiliary')),
  },
  {
    subId: 'SE_QUI',
    words: [words('se'), words('qui', 'que', "qu'")],
    replace: [0, 0],
    replacements: ['ce'],
    message: { fr: 'Devant « qui » ou « que », le pronom démonstratif s’écrit « ce » (« ce qui », « ce que »).', en: 'Use “ce”.' },
    short: { fr: 'Confusion ce/se', en: 'ce/se' },
    safe: true,
  },
  {
    subId: 'S_EST',
    words: [words('il', 'elle', 'on'), words("c'"), words('est', 'était')],
    replace: [1, 1],
    replacements: ["s'"],
    message: { fr: 'Verbe pronominal : « s’est » (« il s’est trompé »), et non « c’est ».', en: 'Use “s’est”.' },
    short: { fr: 'Confusion c’est/s’est', en: 'c’est/s’est' },
    when: (ctx, matched, _before, after) => after?.kind === 'word' && /(?:é|ée|és|ées|i|ie|is|ise|ises|u|ue|us|it|ite|ert|erte|ait)$/u.test(lower(after)) && adjacentWithSpace(ctx, matched[0]!, matched[1]!),
  },
  {
    subId: 'ET_EST',
    words: [
      words('il', 'elle', 'on'),
      words('et'),
      words('pas', 'très', 'trop', 'bien', 'là', 'ici', 'déjà', 'encore', 'toujours', 'jamais', 'parti', 'partie', 'arrivé', 'arrivée', 'venu', 'venue', 'allé', 'allée', 'mort', 'morte', 'né', 'née', 'sorti', 'sortie', 'tombé', 'tombée', 'rentré', 'rentrée', 'resté', 'restée', 'malade', 'fatigué', 'fatiguée', 'content', 'contente', 'sûr', 'sûre', 'vrai', 'possible', 'normal', 'clair', 'important', 'en', 'dans', 'chez', 'au'),
    ],
    replace: [1, 1],
    replacements: ['est'],
    message: { fr: 'Il s’agit du verbe être : « est » (« elle est partie »).', en: 'Use the verb “est”.' },
    short: { fr: 'Confusion et/est', en: 'et/est' },
    when: (_ctx, _m, before) => !(before?.kind === 'word' && ['et', 'ou', 'ni', 'avec', 'pour', 'à', 'de', 'entre'].includes(lower(before))),
  },
  {
    subId: 'EST_ET',
    words: [words('moi', 'toi', 'lui', 'eux'), words('est'), words('moi', 'toi', 'lui', 'elle', 'eux', 'elles', 'nous', 'vous')],
    replace: [1, 1],
    replacements: ['et'],
    message: { fr: 'Pour relier deux mots, on écrit la conjonction « et ».', en: 'Use the conjunction “et”.' },
    short: { fr: 'Confusion et/est', en: 'et/est' },
    safe: true,
  },
  {
    subId: 'SONT',
    words: [words('ils', 'elles'), words('son')],
    replace: [1, 1],
    replacements: ['sont'],
    message: { fr: 'Après « ils » ou « elles », le verbe être s’écrit « sont ».', en: 'Use “sont”.' },
    short: { fr: 'Confusion son/sont', en: 'son/sont' },
    safe: true,
  },
  {
    subId: 'SON',
    words: [words('à', 'de', 'par', 'pour', 'avec', 'dans', 'sur', 'selon', 'chez', 'sans', 'vers'), words('sont')],
    replace: [1, 1],
    replacements: ['son'],
    message: { fr: 'Après une préposition, il faut le déterminant possessif « son ».', en: 'Use the possessive “son”.' },
    short: { fr: 'Confusion son/sont', en: 'son/sont' },
    safe: true,
  },
  {
    subId: 'ONT_ON',
    words: [words('ont'), words('va', 'peut', 'doit', 'sait', 'veut', 'vient', 'se', 'ne', "n'", 'est', 'a', 'y', 'pourrait', 'devrait', 'aurait', 'serait', 'verra', 'fera', 'ira', 'avait', 'était')],
    replace: [0, 0],
    replacements: ['on'],
    message: { fr: 'Ici, il s’agit du pronom « on » (« on va », « on peut »).', en: 'Use the pronoun “on”.' },
    short: { fr: 'Confusion on/ont', en: 'on/ont' },
    safe: true,
  },
  {
    subId: 'UN_PEU',
    words: [words('un', 'très', 'trop', 'si', 'assez', 'à', 'pour'), words('peut')],
    replace: [1, 1],
    replacements: ['peu'],
    message: { fr: 'Adverbe de quantité : « peu » (« un peu », « très peu »).', en: 'Use the adverb “peu”.' },
    short: { fr: 'Confusion peu/peut', en: 'peu/peut' },
    when: (_ctx, matched, _before, after) => lower(matched[0]) !== 'pour' || lower(after) === 'que' || lower(after) === "qu'",
    safe: true,
  },
  {
    subId: 'IL_PEUT',
    words: [words('il', 'elle', 'on', 'ça', 'cela'), words('peu')],
    replace: [1, 1],
    replacements: ['peut'],
    message: { fr: 'Verbe pouvoir : « peut » (« il peut »).', en: 'Use the verb “peut”.' },
    short: { fr: 'Confusion peu/peut', en: 'peu/peut' },
    when: (_ctx, _m, _before, after) => lower(after) !== 'à' && after?.kind === 'word',
  },
  ...forms('CENSE', [['sensé', 'censé'], ['sensée', 'censée'], ['sensés', 'censés'], ['sensées', 'censées']], {
    rest: [words('être', 'faire', 'avoir', 'aller', 'venir', 'savoir', 'dire', 'pouvoir', 'devoir', 'rester', 'arriver', 'partir', 'prendre', 'se', "s'", 'me', "m'", 'te', "t'", 'nous', 'vous', 'remplacer', 'servir', 'représenter', 'permettre', 'protéger', 'aider')],
    replace: [0, 0],
    message: { fr: '« Censé » (supposé) s’écrit avec un c ; « sensé » signifie « qui a du bon sens ».', en: 'Use “censé” (supposed to).' },
    short: { fr: 'Censé/sensé', en: 'censé' },
    safe: true,
  }),
  {
    subId: 'VOIR',
    words: [VOIR_TRIGGERS, words('voire')],
    replace: [1, 1],
    replacements: ['voir'],
    message: { fr: 'Ici, c’est le verbe « voir » ; « voire » signifie « et même ».', en: 'Use the verb “voir”.' },
    short: { fr: 'Voir/voire', en: 'voir' },
    safe: true,
    // « dans les années à venir voire à se pérenniser » : « voire » = « et même ».
    when: (_ctx, _m, _before, after) => !(after?.kind === 'word' && ['à', 'au', 'aux', 'même', 'plus', 'moins', 'très', 'en', 'sur', 'dans', 'pour', 'de', 'des', 'du', 'carrément', 'parfois', 'jamais'].includes(lower(after))),
  },
  {
    subId: 'QUAND',
    words: [words('quant'), words('il', 'elle', 'on', 'je', "j'", 'tu', 'nous', 'vous', 'ils', 'elles', 'même', "c'", 'ce')],
    replace: [0, 0],
    replacements: ['quand'],
    message: { fr: '« Quant » ne s’emploie que dans « quant à » ; ici, c’est « quand » (lorsque).', en: 'Use “quand”.' },
    short: { fr: 'Quand/quant', en: 'quand' },
    safe: true,
  },
  ...forms('SUR_QUE', [['sur', 'sûr'], ['sure', 'sûre'], ['surs', 'sûrs'], ['sures', 'sûres']], {
    lead: [words('suis', 'es', 'est', 'sommes', 'êtes', 'sont', 'être', 'étais', 'était', 'étions', 'étiez', 'étaient', 'serai', 'sera', 'pas', 'bien', 'sûrement')],
    rest: [words('que', "qu'")],
    replace: [1, 1],
    message: { fr: '« Sûr » (certain) prend un accent circonflexe ; « sur » est la préposition.', en: 'Use “sûr” (certain).' },
    short: { fr: 'Sûr/sur', en: 'sûr' },
    safe: true,
  }),
  {
    subId: 'BIEN_SUR',
    words: [words('bien'), words('sur')],
    replace: [1, 1],
    replacements: ['sûr'],
    message: { fr: '« Bien sûr » s’écrit avec un accent circonflexe.', en: 'Write “bien sûr”.' },
    short: { fr: 'Bien sûr', en: 'bien sûr' },
    when: (_ctx, _m, _before, after) => isPunctOrEnd(after) || ['que', "qu'", 'pas', 'mais', 'et', 'je', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles'].includes(lower(after)),
    safe: true,
  },
  ...forms('NOTRE', [['notre', 'nôtre'], ['votre', 'vôtre']], {
    lead: [words('le', 'la')],
    rest: [],
    replace: [1, 1],
    message: { fr: 'Pronom possessif : « le nôtre », « la vôtre » (avec accent).', en: 'Possessive pronoun: “nôtre/vôtre”.' },
    short: { fr: 'Nôtre/notre', en: 'nôtre' },
    safe: true,
  }).map((p) => ({ ...p, when: (_ctx: RuleContext, _m: Token[], _b: Token | undefined, after: Token | undefined) => isPunctOrEnd(after) || ['est', 'sont', 'était', 'a', 'ont', 'et', 'aussi', 'non', 'reste'].includes(lower(after)) })),
  ...forms('NOTRES', [['notres', 'nôtres'], ['votres', 'vôtres'], ['notre', 'nôtres'], ['votre', 'vôtres']], {
    lead: [words('les')],
    rest: [],
    replace: [1, 1],
    message: { fr: 'Pronom possessif : « les nôtres », « les vôtres » (avec accent).', en: 'Possessive pronoun: “nôtres/vôtres”.' },
    short: { fr: 'Nôtre/notre', en: 'nôtre' },
    safe: true,
  }),
  {
    subId: 'DU_PARTICIPE',
    words: [words('ai', 'as', 'a', 'avons', 'avez', 'ont', 'avait', 'avais', 'aurait', 'aurais', 'avoir', 'aura', 'aurai', 'auraient', 'avaient', 'aurions', 'auriez'), words('du'), INFINITIVES_AFTER_DU],
    replace: [1, 1],
    replacements: ['dû'],
    message: { fr: 'Participe passé de devoir : « dû » (« j’ai dû partir »).', en: 'Past participle of devoir: “dû”.' },
    short: { fr: 'Dû/du', en: 'dû' },
    safe: true,
  },
  {
    subId: 'PRET_A',
    words: [words('près'), words('à')],
    replace: [0, 0],
    replacements: ['prêt', 'prête', 'prêts', 'prêtes'],
    message: { fr: '« Prêt à » (disposé à) s’écrit avec un accent circonflexe ; « près » indique la proximité.', en: 'Use “prêt à”.' },
    short: { fr: 'Prêt/près', en: 'prêt' },
    when: (_ctx, _m, before, after) => after?.kind === 'word' && /(?:er|ir|re|oir)$/u.test(lower(after)) && [...lower(after)].length > 3 && lower(before) !== 'de',
  },
  {
    subId: 'LEUR_VERBE',
    words: [words('je', 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'ne', "n'"), words('leurs')],
    replace: [1, 1],
    replacements: ['leur'],
    message: { fr: 'Devant un verbe, le pronom « leur » est invariable.', en: '“leur” (pronoun) is invariable.' },
    short: { fr: 'Leur/leurs', en: 'leur' },
    safe: true,
  },
  {
    subId: 'N_Y',
    words: [words('il'), words('ni'), words('a', 'avait', 'aura', 'aurait', 'eut')],
    replace: [1, 1],
    replacements: ["n'y"],
    message: { fr: 'Négation de « il y a » : « il n’y a ».', en: 'Write “il n’y a”.' },
    short: { fr: 'N’y/ni', en: 'n’y' },
    safe: true,
  },
  {
    subId: 'EN_FAIT',
    words: [words('en'), words('faite')],
    replace: [1, 1],
    replacements: ['fait'],
    message: { fr: 'La locution s’écrit « en fait ».', en: 'Write “en fait”.' },
    short: { fr: 'En fait', en: 'en fait' },
    safe: true,
  },
  {
    subId: 'FAIM',
    words: [words('ai', 'as', 'a', 'avons', 'avez', 'ont', 'avais', 'avait', 'aurai', 'aura'), words('fin')],
    replace: [1, 1],
    replacements: ['faim'],
    message: { fr: 'Envie de manger : « faim » (« j’ai faim »).', en: 'Use “faim” (hunger).' },
    short: { fr: 'Faim/fin', en: 'faim' },
    when: (_ctx, _m, before, after) => isPunctOrEnd(after) && ["j'", 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles'].includes(lower(before)),
    safe: true,
  },
];

/* ------------------------------------------------------------------------------------------ */
/* Locutions figées                                                                            */
/* ------------------------------------------------------------------------------------------ */
const locution = (subId: string, source: string, replacement: string, message: string, short: string, caseSensitive = false): RegexPattern => ({
  subId,
  source,
  replacements: [replacement],
  message: { fr: message, en: `Write “${replacement.replace(/\$\d/g, '…')}”.` },
  short: { fr: short, en: 'Phrase' },
  safe: true,
  caseSensitive,
});

export const locutionRule = regexRule({
  id: 'FR_LOCUTIONS',
  description: { fr: 'Locutions figées (tant pis, se rendre compte, au cours de…)', en: 'French: fixed phrases' },
  category: 'CONFUSED_WORDS',
  issueType: 'grammar',
  languages: ['fr'],
  patterns: [
    locution('TANT_PIS', String.raw`temps\s+(pis|mieux)`, 'tant $1', 'La locution s’écrit « tant pis » / « tant mieux ».', 'Tant pis'),
    locution('RENDRE_COMPTE', String.raw`(rend\p{L}*|rendu\p{L}*|tenir|tient|tiens|tenez|tenu\p{L}*)\s+conte`, '$1 compte', 'Dans « se rendre compte » et « tenir compte », il s’agit d’un compte (calcul), pas d’un conte.', 'Compte/conte'),
    locution('FIN_DE_COMPTE', String.raw`fin\s+de\s+conte`, 'fin de compte', 'La locution s’écrit « en fin de compte ».', 'Compte/conte'),
    locution('AU_COURS_DE', String.raw`au\s+cour\s+(de|des|du|d['’])`, 'au cours $1', 'La locution s’écrit « au cours de ».', 'Au cours de'),
    locution('A_COURT_DE', String.raw`à\s+cour\s+(de|d['’])`, 'à court $1', 'La locution s’écrit « à court de » (manquer de).', 'À court de'),
    locution('OR', String.raw`(?<=^|[.!?…]\s+)Hors(?=\s*,)`, 'Or', 'Pour enchaîner un raisonnement, on écrit « Or, » ; « hors » signifie « en dehors de ».', 'Or/hors', true),
    locution('PARCE_QUE', String.raw`parce-(que|qu['’])`, 'parce $1', '« Parce que » s’écrit en deux mots, sans trait d’union.', 'Parce que'),
  ],
});

/* ------------------------------------------------------------------------------------------ */
/* Typographie                                                                                 */
/* ------------------------------------------------------------------------------------------ */
const NBSP = '\u00A0';

export const frenchTypographyRule = regexRule({
  id: 'FR_TYPOGRAPHIE',
  description: { fr: 'Typographie : « etc. », espace avant % et €, traits d’union (ci-dessous, est-ce que…)', en: 'French: typography' },
  category: 'TYPOGRAPHY',
  issueType: 'typographical',
  languages: ['fr'],
  patterns: [
    { subId: 'ETC', source: String.raw`etc(?:\s*\.{2,}|\s*…)`, replacements: ['etc.'], message: { fr: '« Etc. » s’écrit avec un seul point (jamais de points de suspension).', en: 'Write “etc.”.' }, short: { fr: 'Etc.', en: 'etc.' }, confident: false },
    { subId: 'ESPACE_UNITE', source: String.raw`(\p{N}+)(%|€)(?![0-9A-Fa-f]{2})`, replacements: [`$1${NBSP}$2`], message: { fr: 'En français, « % » et « € » sont précédés d’une espace insécable (« 10 % »).', en: 'Add a non-breaking space before % and €.' }, short: { fr: 'Espace', en: 'Space' }, safe: true },
    { subId: 'QU_EST_CE', source: String.raw`qu(['’])est\s+ce\s+(que|qui|qu['’])`, replacements: ['qu$1est-ce $2'], message: { fr: 'La tournure s’écrit « qu’est-ce que », avec un trait d’union.', en: 'Write “qu’est-ce que”.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, safe: true },
    { subId: 'EST_CE', source: String.raw`(?<=^|[.!?…]\s+|(?:pourquoi|comment|quand|où|combien)\s+)([Ee])st\s+ce\s+(que|qu['’])`, replacements: ['$1st-ce $2'], message: { fr: 'La tournure interrogative s’écrit « est-ce que », avec un trait d’union.', en: 'Write “est-ce que”.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, safe: true },
    { subId: 'CI_DESSOUS', source: String.raw`ci\s+(dessous|dessus|joint|jointe|joints|jointes|après|contre|inclus|incluse)`, replacements: ['ci-$1'], message: { fr: 'Cette locution prend un trait d’union (« ci-dessous », « ci-joint »).', en: 'Hyphenate.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, safe: true },
    { subId: 'AU_DESSUS', source: String.raw`(au|par|là)\s+(dessus|dessous)`, replacements: ['$1-$2'], message: { fr: 'Cette locution prend un trait d’union (« au-dessus », « par-dessous », « là-dessus »).', en: 'Hyphenate.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, safe: true },
    { subId: 'LA_HAUT', source: String.raw`là\s+haut`, replacements: ['là-haut'], message: { fr: '« Là-haut » prend un trait d’union.', en: 'Write “là-haut”.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, safe: true },
    { subId: 'EN_DESSOUS', source: String.raw`en-(dessous|dessus)`, replacements: ['en $1'], message: { fr: '« En dessous » s’écrit sans trait d’union.', en: 'No hyphen in “en dessous”.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, safe: true },
    { subId: 'ENTRE_TEMPS', source: String.raw`entre\s+temps`, replacements: ['entre-temps'], message: { fr: '« Entre-temps » prend un trait d’union.', en: 'Write “entre-temps”.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, confident: false },
    { subId: 'RENDEZ_VOUS', source: String.raw`rendez\s+vous`, replacements: ['rendez-vous'], message: { fr: 'Le nom « rendez-vous » prend un trait d’union.', en: 'Write “rendez-vous”.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, safe: true },
    { subId: 'APRES_MIDI', source: String.raw`(cet|l['’]|un|chaque|cette|les|des|bon|bonne)\s+après\s+midi`, replacements: ['$1 après-midi'], message: { fr: 'Le nom « après-midi » prend un trait d’union.', en: 'Write “après-midi”.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, safe: true },
    { subId: 'ARC_EN_CIEL', source: String.raw`arcs?\s+en\s+ciel`, replacements: ['arc-en-ciel'], message: { fr: '« Arc-en-ciel » prend deux traits d’union.', en: 'Write “arc-en-ciel”.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, safe: true },
    { subId: 'TOUT_A_FAIT', source: String.raw`tout-à-(fait|coup|l['’]heure)`, replacements: ['tout à $1'], message: { fr: 'Cette locution s’écrit sans trait d’union.', en: 'No hyphens.' }, short: { fr: 'Trait d’union', en: 'Hyphen' }, safe: true },
  ],
});

export const hoursRule = regexRule({
  id: 'FR_HEURES',
  description: { fr: 'Heures : « 14 h 30 » plutôt que « 14h30 »', en: 'French: time notation' },
  category: 'TYPOGRAPHY',
  issueType: 'typographical',
  languages: ['fr'],
  picky: true,
  patterns: [
    { subId: 'H_MINUTES', source: String.raw`([01]?\p{N}|2[0-4])h(\p{N}{2})`, replacements: [`$1${NBSP}h${NBSP}$2`], message: { fr: 'En typographie soignée, on écrit « 14 h 30 », avec des espaces insécables.', en: 'Write “14 h 30”.' }, short: { fr: 'Heure', en: 'Time' }, safe: true },
    { subId: 'H', source: String.raw`([01]?\p{N}|2[0-4])h`, replacements: [`$1${NBSP}h`], message: { fr: 'En typographie soignée, on écrit « 14 h », avec une espace insécable.', en: 'Write “14 h”.' }, short: { fr: 'Heure', en: 'Time' }, safe: true },
  ],
});

/* ------------------------------------------------------------------------------------------ */
/* Majuscules : noms de langues (« en Français » → « en français »)                             */
/* ------------------------------------------------------------------------------------------ */
const LANGUAGES = new Set(['français', 'anglais', 'espagnol', 'allemand', 'italien', 'portugais', 'chinois', 'japonais', 'arabe', 'russe', 'créole', 'néerlandais', 'grec', 'latin', 'breton', 'basque', 'corse', 'occitan', 'coréen', 'turc', 'polonais', 'hindi', 'swahili', 'malgache', 'tamoul', 'vietnamien', 'hébreu', 'catalan']);

export const languageCaseRule: Rule = {
  id: 'FR_MAJUSCULE_LANGUES',
  description: { fr: 'Noms de langues en minuscules (« en français »)', en: 'French: language names are lowercase' },
  category: 'CASING',
  issueType: 'typographical',
  languages: ['fr'],
  check(ctx) {
    const hits: RuleHit[] = [];
    const tokens = ctx.significant;
    for (let i = 1; i < tokens.length; i++) {
      const token = tokens[i]!;
      const before = tokens[i - 1]!;
      if (token.kind !== 'word' || !/^\p{Lu}\p{Ll}+$/u.test(token.text) || !LANGUAGES.has(token.text.toLowerCase())) continue;
      const b = lower(before);
      // « en Français », « parler Anglais », « traduit de l'Espagnol », « cours d'Allemand ».
      const languageContext = b === 'en' || /^(?:parl\p{L}*|apprend\p{L}*|appris|étudi\p{L}*|tradu\p{L}*|comprend\p{L}*|écri\p{L}*)$/u.test(b) || ((b === "l'" || b === "d'") && ['cours', 'traduit', 'traduite', 'professeur', 'prof', 'leçon', 'examen', 'niveau', 'du'].includes(lower(tokens[i - 2])));
      if (!languageContext || !joined(ctx, before, token)) continue;
      // « en Corse » : l'île, pas la langue.
      if (b === 'en' && lower(token) === 'corse') continue;
      hits.push({
        offset: token.start,
        length: token.end - token.start,
        message: t({ fr: 'Le nom d’une langue s’écrit avec une minuscule (« en français »).', en: 'Language names are lowercase in French.' }, ctx.base),
        shortMessage: t({ fr: 'Minuscule', en: 'Lowercase' }, ctx.base),
        replacements: [token.text.toLowerCase()],
        safe: true,
      });
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Anglicismes et tournures critiquées                                                          */
/* ------------------------------------------------------------------------------------------ */
export const anglicismRule = regexRule({
  id: 'FR_ANGLICISMES',
  description: { fr: 'Anglicismes (« faire du sens », « adresser un problème »…)', en: 'French: anglicisms' },
  category: 'STYLE',
  issueType: 'style',
  languages: ['fr'],
  patterns: [
    ...([['fait', 'a'], ['font', 'ont'], ['faire', 'avoir'], ['faisait', 'avait'], ['ferait', 'aurait'], ['fera', 'aura'], ['fasse', 'ait']] as const).map(([wrong, right]): RegexPattern => ({
      subId: 'FAIRE_SENS',
      source: String.raw`${wrong}\s+(du|plus\s+de|moins\s+de|aucun)\s+sens`,
      replacements: [`${right} $1 sens`],
      message: { fr: '« Faire du sens » est un calque de l’anglais ; en français, une chose « a du sens ».', en: 'Anglicism: use “avoir du sens”.' },
      short: { fr: 'Anglicisme', en: 'Anglicism' },
    })),
    { subId: 'ADRESSER', source: String.raw`(adress\p{L}*)\s+(un|une|le|la|les|ce|cette|ces|des|nos|vos|leurs)\s+(problèmes?|questions?|sujets?|enjeux|défis?|besoins?|préoccupations?)`, replacements: [], message: { fr: '« Adresser un problème » est un calque de l’anglais ; préférez « traiter », « aborder » ou « résoudre ».', en: 'Anglicism: use “traiter”, “aborder”.' }, short: { fr: 'Anglicisme', en: 'Anglicism' } },
    { subId: 'EN_CHARGE_DE', source: String.raw`(?<!pris\p{L}*\s|prend\p{L}*\s|prendre\s|prise\s)en\s+charge\s+(de|du|des|d['’])`, replacements: ['chargé $1', 'responsable $1'], message: { fr: '« Être en charge de » est un calque de l’anglais ; préférez « chargé de » ou « responsable de ».', en: 'Anglicism: use “chargé de”.' }, short: { fr: 'Anglicisme', en: 'Anglicism' } },
    { subId: 'AU_FINAL', source: String.raw`au\s+final`, replacements: ['finalement', 'en fin de compte'], message: { fr: '« Au final » est critiqué ; préférez « finalement » ou « en fin de compte ».', en: 'Use “finalement”.' }, short: { fr: 'Registre', en: 'Register' } },
    { subId: 'DES_FOIS', source: String.raw`des\s+fois(?!\s+que)`, replacements: ['parfois', 'quelquefois'], message: { fr: '« Des fois » est familier ; à l’écrit, préférez « parfois ».', en: 'Informal: use “parfois”.' }, short: { fr: 'Registre', en: 'Register' } },
  ],
});

export const FRENCH_EXTRA_RULES: Rule[] = [subjectVerbAgreementRule, missingNeRule, infinitiveRule, locutionRule, frenchTypographyRule, hoursRule, languageCaseRule, anglicismRule];
