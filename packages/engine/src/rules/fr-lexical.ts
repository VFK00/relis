/**
 * Accords et formes verbales tranchés par le lexique morphologique (nature, nombre, mode) :
 * - DET_SINGULIER : déterminant singulier + nom ou adjectif seulement pluriel (« la réputations ») ;
 * - INFINITIF : participe passé là où il faut l'infinitif (« afin de lutté », « pouvait empêché ») ;
 * - PARTICIPE : accent oublié sur un participe (« ont été accompagnes », « fut inhume »).
 *
 * Chaque cas exige que TOUTES les analyses du mot excluent la lecture correcte : une seule lecture
 * possible suffit à se taire. Sans lexique, la règle ne signale rien.
 */
import type { Analysis, Lexicon } from '../lexicon/lexicon.ts';
import type { Token } from '../text/tokenize.ts';
import { groupAgreementHits } from './fr-accord.ts';
import { genderAgreementHits } from './fr-gender.ts';
import { analysesOf } from './morpho.ts';
import { lower, preserveCase, t, type Rule, type RuleContext, type RuleHit } from './types.ts';

const isVerb = (a: Analysis) => a.pos === 'verb' || a.pos === 'auxiliary';
const nominal = (a: Analysis) => a.pos === 'noun' || a.pos === 'adjective';
const pastParticiple = (a: Analysis) => isVerb(a) && a.mood === 'participle' && a.tense === 'past';
const FINITE = new Set(['indicative', 'subjunctive', 'conditional', 'imperative']);
const finite = (a: Analysis) => isVerb(a) && FINITE.has(a.mood ?? '');

const SINGULAR_DETERMINERS = new Set([
  'le', 'la', "l'", 'un', 'une', 'ce', 'cet', 'cette', 'mon', 'ma', 'ton', 'ta', 'son', 'sa', 'notre', 'votre', 'chaque', 'au', 'du', 'quel', 'quelle',
  'aucun', 'aucune', 'nul', 'nulle',
]);
/** Avant « le », « la », « l' » pronoms (« je la regarde ») : pas un déterminant. */
const CLITIC_CONTEXT = new Set(['je', "j'", 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'ne', "n'", 'me', "m'", 'te', "t'", 'se', "s'", 'qui', 'que', "qu'"]);
/** « rien de prévu », « quelque chose de changé » : participe adjectif, correct après ces mots. */
const PARTICIPLE_AFTER_DE = new Set(['rien', 'chose', 'personne', 'quoi', "quelqu'un", 'autre', 'plus', 'moins', 'ça', 'cela', 'ceci', 'tant', 'beaucoup', 'peu', 'trop', 'assez', 'nombre']);
const MODAL_LEMMAS = new Set(['pouvoir', 'devoir', 'vouloir', 'falloir', 'savoir', 'aller', 'faire', 'laisser', 'oser', 'sembler', 'paraître', 'venir']);
const SKIPPABLE = new Set([
  'pas', 'plus', 'jamais', 'rien', 'bien', 'mieux', 'encore', 'déjà', 'toujours', 'aussi', 'ainsi', 'également', 'souvent', 'enfin', 'notamment', 'tous', 'toutes',
  'tout', 'très', 'beaucoup', 'vraiment', 'me', "m'", 'te', "t'", 'se', "s'", 'le', 'la', 'les', "l'", 'lui', 'leur', 'y', 'en', 'nous', 'vous', 'ne', "n'",
]);
/** Noms sans déterminant après avoir/être (« avoir affaire », « c'est peine perdue »). */
const IDIOM_NOUNS = new Set(['affaire', 'envie', 'confiance', 'force', 'peine', 'chose', 'cause', 'contrôle', 'escalade', 'besoin', 'faim', 'soif', 'peur', 'honte', 'raison', 'tort', 'lieu', 'droit', 'part', 'accès', 'recours', 'trait', 'mal', 'froid', 'chaud', 'crâne', 'charge', 'garde', 'vue', 'titre', 'rapport', 'suite', 'cours', 'mesure', 'preuve', 'règle', 'coutume', 'mode', 'question', 'fête', 'grâce', 'pitié', 'hâte', 'tendance', 'dispense', 'urgence', 'conscience', 'connaissance', 'intérêt', 'priorité', 'obligation', 'vocation']);
const DETERMINERS = new Set(['les', 'des', 'un', 'une', 'le', 'la', "l'", 'ces', 'ses', 'mes', 'tes', 'nos', 'vos', 'leurs', 'aux', 'du', 'au']);

const FIXED_ACCENTS = new Map([
  ['voila', 'voilà'], ['vis-a-vis', 'vis-à-vis'], ['la-dessus', 'là-dessus'], ['la-dessous', 'là-dessous'], ['la-bas', 'là-bas'],
  ['la-haut', 'là-haut'], ['la-dedans', 'là-dedans'], ['au-dela', 'au-delà'], ['au-deca', 'au-deçà'],
]);

const LETTERS = [...'abcdefghijklmnopqrstuvwxyzéèêëàâîïôûùüç'];
/** Mots à une lettre près (insertion, suppression, substitution, inversion). */
function nearWords(word: string): string[] {
  const out: string[] = [];
  for (let k = 0; k <= word.length; k++) {
    for (const c of LETTERS) out.push(word.slice(0, k) + c + word.slice(k));
    if (k < word.length) {
      out.push(word.slice(0, k) + word.slice(k + 1));
      for (const c of LETTERS) if (c !== word[k]) out.push(word.slice(0, k) + c + word.slice(k + 1));
      if (k + 1 < word.length) out.push(word.slice(0, k) + word[k + 1] + word[k] + word.slice(k + 2));
    }
  }
  return out;
}

function singularOf(lexicon: Lexicon, word: string, plural: Analysis[]): string | undefined {
  const candidates: string[] = [];
  if (/aux$/u.test(word)) candidates.push(word.slice(0, -3) + 'al', word.slice(0, -3) + 'ail');
  if (/[sx]$/u.test(word)) candidates.push(word.slice(0, -1));
  const lemmas = new Set(plural.map((a) => a.lemma));
  return candidates.find((c) => analysesOf(lexicon, c).some((a) => nominal(a) && (a.number === 's' || a.number === 'i') && lemmas.has(a.lemma)));
}

export const lexicalAgreementRule: Rule = {
  id: 'FR_ACCORD_LEXIQUE',
  description: { fr: 'Accords et formes verbales vérifiés avec le lexique (« la réputation », « afin de lutter », « ont été accompagnés »)', en: 'French: agreement and verb forms checked with the lexicon' },
  category: 'GRAMMAR',
  issueType: 'grammar',
  languages: ['fr'],
  check(ctx) {
    const lexicon = ctx.lexicon;
    if (!lexicon) return [];
    const tokens = ctx.significant;
    const word = (i: number): Token | undefined => (tokens[i]?.kind === 'word' ? tokens[i] : undefined);
    const of = (token: Token | undefined) => (token ? analysesOf(lexicon, token.text) : []);
    const glued = (a: Token, b: Token) => a.end === b.start || /^\s+$/u.test(ctx.text.slice(a.end, b.start));
    const hits: RuleHit[] = [];
    const push = (token: Token, replacement: string, subId: string, message: { fr: string; en: string }, short: { fr: string; en: string }): void => {
      hits.push({ offset: token.start, length: token.end - token.start, message: t(message, ctx.base), shortMessage: t(short, ctx.base), replacements: [replacement], subId });
    };

    for (let i = 0; i + 1 < tokens.length; i++) {
      const cur = word(i);
      const next = word(i + 1);
      if (!cur || !next || !glued(cur, next) || next.elided) continue;
      const key = lower(cur);
      const n = next.text;
      if (n !== n.toLowerCase()) continue;
      const nextAnalyses = of(next);
      if (!nextAnalyses.length) continue;

      // « la réputations », « un plans », « au moindres » → singulier.
      if (SINGULAR_DETERMINERS.has(key) && !(['le', 'la', "l'"].includes(key) && CLITIC_CONTEXT.has(lower(word(i - 1))))) {
        const nominals = nextAnalyses.filter(nominal);
        // « un dans la salle » (« un » pronom, « dans » pas un nom), « vingt et un législateurs ».
        const onlyNominal = !nextAnalyses.some((a) => ['preposition', 'adverb', 'conjunction', 'pronoun', 'determiner'].includes(a.pos ?? ''));
        const numeral = (key === 'un' || key === 'une') && ['et', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'].includes(lower(word(i - 1)));
        // « son unanimes » est plutôt « sont unanimes » : après un possessif ou « ce » (homophones de
        // sont, ça, se…), un adjectif seul ne tranche pas ; il faut un nom.
        const ambiguousDeterminer = ['son', 'sa', 'ce', 'ces', 'mon', 'ton', 'ma', 'ta'].includes(key) && !nominals.some((a) => a.pos === 'noun');
        // « les représentants son élus » : c'est « sont » (FR_HOMOPHONES), pas un singulier à rétablir.
        const before = of(word(i - 1));
        const forSont = key === 'son' && (['ils', 'elles'].includes(lower(word(i - 1))) || (before.length > 0 && before.every((a) => a.pos === 'noun' && a.number === 'p')));
        if (onlyNominal && !numeral && !ambiguousDeterminer && !forSont && nominals.every((a) => a.number === 'p')) {
          const singular = singularOf(lexicon, n, nominals);
          if (singular) {
            push(next, singular, 'DET_SINGULIER', { fr: 'Après le déterminant singulier « {d} », le nom s’accorde au singulier : « {r} ».'.replace('{d}', cur.text).replace('{r}', singular), en: 'Use the singular after a singular determiner.' }, { fr: 'Accord en nombre', en: 'Number agreement' });
            // « l'années 1980 » : peut-être « les années » ; on demande un clic.
            if (key === "l'") hits[hits.length - 1]!.confident = false;
            // « et la suivis des yeux » : « la » pronom devant un verbe conjugué.
            if (['le', 'la'].includes(key) && nextAnalyses.some((a) => (a.pos === 'verb' || a.pos === 'auxiliary') && ['indicative', 'subjunctive', 'conditional', 'imperative'].includes(a.mood ?? ''))) hits[hits.length - 1]!.confident = false;
            continue;
          }
        }
      }
    }

    // Participe passé à la place de l'infinitif.
    for (let i = 0; i < tokens.length; i++) {
      const trigger = word(i);
      if (!trigger) continue;
      const tr = lower(trigger);
      const prev = lower(word(i - 1));
      let triggered = false;
      if (tr === 'de' || tr === "d'") triggered = !PARTICIPLE_AFTER_DE.has(prev) && prev !== 'que' && prev !== 'de';
      else if (tr === 'à' || tr === 'pour' || tr === 'sans') triggered = true;
      else triggered = of(trigger).some((a) => finite(a) && MODAL_LEMMAS.has(a.lemma)) && !of(trigger).some((a) => a.pos === 'noun');
      if (!triggered) continue;
      let j = i + 1;
      while (j < tokens.length && j - i <= 3 && word(j) && SKIPPABLE.has(lower(word(j)))) j++;
      const target = word(j);
      if (!target || target.elided || !glued(tokens[j - 1]!, target) || target.text !== target.text.toLowerCase()) continue;
      const m = /^(.+?)(é|ée|és|ées|ez)$/u.exec(target.text);
      if (!m || [...target.text].length < 4) continue;
      // « pour employés » : participe pluriel employé comme nom ; « à » + « ez » n'existe pas.
      if (tr === 'pour' && (m[2] === 'és' || m[2] === 'ées')) continue;
      const analyses = of(target);
      if (!analyses.length || analyses.some((a) => nominal(a) || a.pos === 'preposition' || a.pos === 'adverb')) continue;
      if (m[2] === 'ez' ? !analyses.every(finite) : !analyses.every(pastParticiple)) continue;
      const infinitive = `${m[1]}er`;
      if (!analysesOf(lexicon, infinitive).some((a) => isVerb(a) && a.mood === 'infinitive')) continue;
      const after = lower(word(j + 1));
      if (after === "qu'" || after === 'que') continue;
      push(target, infinitive, 'INFINITIF', { fr: `Après « ${trigger.text} », le verbe se met à l’infinitif : « ${infinitive} ».`, en: `Use the infinitive “${infinitive}”.` }, { fr: 'Infinitif', en: 'Infinitive' });
    }

    // Accent oublié sur un participe : « a indique » → « indiqué », « les inculpes » → « inculpés ».
    for (let i = 1; i < tokens.length; i++) {
      const target = word(i);
      if (!target || target.elided || target.text !== target.text.toLowerCase()) continue;
      const m = /^(.+)e(s?)$/u.exec(target.text);
      if (!m) continue;
      const analyses = of(target);
      // Lectures conjuguées seulement ; une lecture de nom est tolérée juste après un auxiliaire
      // (« s'y fût laisse prendre » : « laisse » n'y est pas le nom).
      const nounToo = analyses.some((a) => a.pos === 'noun') && analyses.every((a) => finite(a) || a.pos === 'noun') && analyses.some(finite);
      if (!analyses.length || !(analyses.every((a) => finite(a)) || nounToo)) continue;
      if (nounToo && ['de', "d'", 'à', 'au', 'aux'].includes(lower(word(i + 1)))) continue;
      const fixed = `${m[1]}é${m[2]}`;
      const fixedAnalyses = analysesOf(lexicon, fixed);
      if (!fixedAnalyses.some(pastParticiple)) continue;
      let j = i - 1;
      const adverb = (tok: Token | undefined) => of(tok).length > 0 && of(tok).every((a) => a.pos === 'adverb');
      while (j > 0 && word(j) && (SKIPPABLE.has(lower(word(j))) || adverb(word(j))) && !of(word(j)).some((a) => a.pos === 'auxiliary')) j--;
      const before = word(j);
      if (!before || !glued(before, tokens[j + 1]!)) continue;
      const b = lower(before);
      const beforeAnalyses = of(before);
      // « Ont y retrouve », « ont la loue » : un participe suit son auxiliaire sans pronom complément.
      if (tokens.slice(j + 1, i).some((tok) => ['me', "m'", 'te', "t'", 'se', "s'", 'le', 'la', 'les', "l'", 'lui', 'leur', 'y', 'nous', 'vous', 'ne', "n'"].includes(lower(tok))) && beforeAnalyses.some((a) => a.pos === 'auxiliary')) continue;
      // « a », « ont », « été », « fut », « ayant »… (« à » n'est pas un auxiliaire).
      const afterAuxiliary = beforeAnalyses.some((a) => a.pos === 'auxiliary');
      const afterDeterminer = j === i - 1 && DETERMINERS.has(b) && fixedAnalyses.some(nominal);
      const afterPluralNoun = j === i - 1 && m[2] === 's' && beforeAnalyses.length > 0 && beforeAnalyses.every((a) => a.pos === 'noun' && a.number === 'p');
      if (!(afterAuxiliary || afterDeterminer || afterPluralNoun)) continue;
      // Lecture nominale : seulement collé à un auxiliaire en minuscules (« fût laisse »), pas « est en
      // cause », « ont la charge », « A titre ».
      if (nounToo && (!afterAuxiliary || j !== i - 1 || before.text !== b)) continue;
      // Après être, un nom attribut est correct (« je suis juge ») sauf forme pronominale (« s'y fût laisse ») ;
      // « il y a cuisine » non plus.
      const reflexive = [word(j - 1), word(j - 2)].some((x) => ['se', "s'", 'me', "m'", 'te', "t'"].includes(lower(x)));
      if (nounToo && ((!beforeAnalyses.some((a) => a.lemma === 'avoir') && !reflexive) || (b === 'a' && lower(word(j - 1)) === 'y'))) continue;
      if (target.text === 'dores' || IDIOM_NOUNS.has(target.text) || ['ne', "n'"].includes(lower(word(i - 1)))) continue;
      if (nounToo) {
        push(target, fixed, 'PARTICIPE', { fr: `Il s’agit du participe passé : « ${fixed} ».`, en: `Use the past participle “${fixed}”.` }, { fr: 'Participe passé', en: 'Past participle' });
        hits[hits.length - 1]!.confident = false;
        continue;
      }
      push(target, fixed, 'PARTICIPE', { fr: `Il s’agit du participe passé : « ${fixed} ».`, en: `Use the past participle “${fixed}”.` }, { fr: 'Participe passé', en: 'Past participle' });
      // « Des allumes barbecues » (allume-barbecues) : après un déterminant, un clic.
      if (!afterAuxiliary) hits[hits.length - 1]!.confident = false;
    }
    // Formes figées : « voila », « la-dessus », « vis-a-vis ».
    for (const tok of tokens) {
      if (tok.kind !== 'word') continue;
      const fixed = FIXED_ACCENTS.get(lower(tok));
      // « il se voila la face » : passé simple de « voiler ».
      if (!fixed || (fixed === 'voilà' && ['se', 'la', 'le', "l'", 'les', 'lui', 'il', 'elle', 'on'].includes(lower(tokens[tokens.indexOf(tok) - 1])))) continue;
      push(tok, preserveCase(tok.text, fixed), 'ACCENT_FIGE', { fr: `On écrit « ${fixed} ».`, en: `Write “${fixed}”.` }, { fr: 'Accent', en: 'Accent' });
      hits[hits.length - 1]!.confident = false;
    }
    // « a été inventer », « avait été exécuter », « a-t-il été nommer » → participe passé.
    for (let i = 1; i + 1 < tokens.length; i++) {
      const ete = word(i);
      if (!ete || ete.text !== 'été') continue;
      let k = i - 1;
      while (k > 0 && k >= i - 3 && (SKIPPABLE.has(lower(word(k))) || /^-t?-?(?:il|elle|on|ils|elles)$/u.test(tokens[k]!.text) || ['il', 'elle', 'on', 'ils', 'elles', '-'].includes(lower(tokens[k])))) k--;
      if (!of(word(k)).some((a) => a.pos === 'auxiliary' && a.lemma === 'avoir')) continue;
      let j = i + 1;
      while (j < tokens.length && j - i <= 3 && word(j) && SKIPPABLE.has(lower(word(j)))) j++;
      const target = word(j);
      if (!target || target.elided || !glued(tokens[j - 1]!, target) || !/^\p{Ll}+er$/u.test(target.text) || [...target.text].length < 5) continue;
      const analyses = of(target);
      if (!analyses.length || !analyses.every((a) => isVerb(a) && a.mood === 'infinitive')) continue;
      const participle = `${target.text.slice(0, -2)}é`;
      if (!analysesOf(lexicon, participle).some(pastParticiple)) continue;
      // « il a été chercher le pain » (= il est allé chercher) : tournure familière correcte.
      if (DETERMINERS.has(lower(word(j + 1))) || of(word(j + 1)).some((a) => a.pos === 'determiner') || ['me', 'te', 'se', 'nous', 'vous', 'lui'].includes(lower(word(i + 1)))) continue;
      const stem = target.text.slice(0, -2);
      push(target, participle, 'ETE_PARTICIPE', { fr: `Après « été », le participe passé : « ${participle} ».`, en: `Use the past participle “${participle}”.` }, { fr: 'Participe passé', en: 'Past participle' });
      hits[hits.length - 1]!.replacements.push(`${stem}ée`, `${stem}és`, `${stem}ées`);
    }
    // « je ne pourrais pas vive » → « vivre », « je ne puis amer que toi » → « aimer » : après un modal,
    // un mot qui n'est pas un infinitif mais en devient un par une seule lettre.
    for (let i = 0; i + 1 < tokens.length; i++) {
      const modal = word(i);
      // « savoir », « devoir » prennent souvent un nom (« il sait le nombre », « on doit la peine »).
      if (!modal || !of(modal).some((a) => finite(a) && ['pouvoir', 'vouloir'].includes(a.lemma))) continue;
      // « puis » est surtout la conjonction (« puis retourne en Chine »).
      if (of(modal).some((a) => a.pos === 'noun') || lower(modal) === 'puis') continue;
      let j = i + 1;
      while (j < tokens.length && j - i <= 3 && word(j) && SKIPPABLE.has(lower(word(j))) && !['le', 'la', 'les', "l'"].includes(lower(word(j)))) j++;
      const target = word(j);
      if (!target || target.elided || !glued(tokens[j - 1]!, target) || !/^\p{Ll}{3,}$/u.test(target.text)) continue;
      if (of(target).some((a) => a.pos === 'noun')) continue;
      const analyses = of(target);
      if (!analyses.length || analyses.some((a) => isVerb(a) && (a.mood === 'infinitive' || a.mood === 'participle')) || analyses.some((a) => ['adverb', 'pronoun', 'preposition', 'conjunction', 'determiner'].includes(a.pos ?? ''))) continue;
      if (of(word(j + 1)).some((a) => isVerb(a) && a.mood === 'infinitive')) continue;
      const fixes = [...new Set(nearWords(target.text))].filter((c) => analysesOf(lexicon, c).some((a) => isVerb(a) && a.mood === 'infinitive'));
      if (fixes.length !== 1) continue;
      push(target, fixes[0]!, 'MODAL_INFINITIF', { fr: `Après « ${modal.text} », un infinitif est attendu : « ${fixes[0]} » ?`, en: `Infinitive expected: “${fixes[0]}”?` }, { fr: 'Infinitif', en: 'Infinitive' });
      hits[hits.length - 1]!.confident = false;
    }
    for (let i = 0; i + 1 < tokens.length; i++) {
      const cur = word(i);
      const next = word(i + 1);
      if (!cur || !next || !glued(cur, next) || next.elided || next.text !== next.text.toLowerCase()) continue;
      const key = lower(cur);
      const nextAnalyses = of(next);
      // « fait parti des restaurants » → « partie ».
      if (next.text === 'parti' && of(cur).some((a) => a.lemma === 'faire' && isVerb(a)) && ['de', "d'", 'des', 'du', 'intégrante'].includes(lower(word(i + 2)))) {
        push(next, 'partie', 'FAIT_PARTIE', { fr: 'On écrit « faire partie de ».', en: 'Use “faire partie de”.' }, { fr: 'faire partie', en: 'faire partie' });
        continue;
      }
      // « des plus agréable » → « agréables ».
      if (key === 'plus' || key === 'moins') {
        if (lower(word(i - 1)) !== 'des' || !nextAnalyses.length || !nextAnalyses.every((a) => a.pos === 'adjective' && a.number === 's')) continue;
        const plural = [`${next.text}s`, next.text.replace(/al$/u, 'aux')].find((c) => c !== next.text && analysesOf(lexicon, c).some((a) => a.pos === 'adjective' && a.number === 'p'));
        if (!plural) continue;
        push(next, plural, 'DES_PLUS', { fr: `Après « des ${key} », l’adjectif se met au pluriel : « ${plural} ».`, en: `Use the plural “${plural}”.` }, { fr: 'Accord en nombre', en: 'Number agreement' });
        hits[hits.length - 1]!.confident = false;
        continue;
      }
      // « il ne réussi qu'une passe » → « réussit » : participe seul après un sujet.
      if (['il', 'elle', 'on'].includes(key) || ((key === 'ne' || key === "n'") && ['il', 'elle', 'on'].includes(lower(word(i - 1))))) {
        if (!/i$/u.test(next.text) || !nextAnalyses.length || !nextAnalyses.every(pastParticiple)) continue;
        const conjugated = `${next.text}t`;
        if (!analysesOf(lexicon, conjugated).some((a) => finite(a) && a.person === 3)) continue;
        push(next, conjugated, 'SUJET_PARTICIPE', { fr: `Sans auxiliaire, le verbe est conjugué : « ${conjugated} ».`, en: `Use the conjugated form “${conjugated}”.` }, { fr: 'Verbe conjugué', en: 'Conjugated verb' });
        hits[hits.length - 1]!.confident = false;
        continue;
      }
      // « Les serveurs sont accueillant » → « accueillants ».
      if (['sont', 'étaient', 'seront', 'furent', 'soient', 'seraient'].includes(key)) {
        // Le participe présent invariable (« accueillant ») n'empêche pas la lecture adjective.
        const agreeing = nextAnalyses.filter((a) => !(isVerb(a) && a.mood === 'participle' && a.tense === 'present'));
        if (!agreeing.length || !agreeing.every((a) => (a.pos === 'adjective' || pastParticiple(a)) && a.number === 's' && a.gender !== 'f')) continue;
        // « ce sont », « se l'étaient disputé » (accord avec le complément placé avant).
        if (['ce', "c'", "l'", 'le', 'la', 'les', 'en'].includes(lower(word(i - 1)))) continue;
        // « elles se sont parlé », « ils se sont succédé » : complément indirect, participe invariable.
        if (['se', "s'"].includes(lower(word(i - 1))) && /^(?:parlé|succédé|téléphoné|menti|souri|ri|nui|plu|déplu|suffi|survécu|ressemblé|permis|promis|rendu|dit|écrit|demandé|donné|fait)$/u.test(next.text)) continue;
        const plural = [`${next.text}s`, next.text.replace(/al$/u, 'aux'), next.text.replace(/eau$/u, 'eaux')].find((c) => c !== next.text && analysesOf(lexicon, c).some((a) => (a.pos === 'adjective' || pastParticiple(a)) && a.number === 'p'));
        if (!plural) continue;
        push(next, plural, 'ATTRIBUT_PLURIEL', { fr: `Le sujet est au pluriel : « ${plural} ».`, en: `Use the plural “${plural}”.` }, { fr: 'Accord en nombre', en: 'Number agreement' });
        hits[hits.length - 1]!.confident = false;
      }
    }
    // Accent oublié qui donne un verbe conjugué là où il en faut pas :
    // « la reforme protestante » (après un déterminant), « très bien decore » (après « très »).
    const accented = (w: string): string[] => {
      const out: string[] = [];
      for (let k = 0; k < w.length; k++) if (w[k] === 'e') for (const c of ['é', 'è', 'ê']) out.push(w.slice(0, k) + c + w.slice(k + 1));
      return out;
    };
    for (let i = 1; i < tokens.length; i++) {
      const target = word(i);
      const before = word(i - 1);
      if (!target || !before || target.elided || !glued(before, target) || !/^\p{Ll}{4,}$/u.test(target.text) || !target.text.includes('e')) continue;
      const analyses = of(target);
      if (!analyses.length || !analyses.every(finite)) continue;
      const b = lower(before);
      const afterDet = DETERMINERS.has(b) || ['ce', 'cette', 'cet', 'sa', 'son', 'ma', 'mon', 'ta', 'ton', 'notre', 'votre'].includes(b);
      const afterIntensifier = ['très', 'trop', 'assez', 'fort'].includes(b) || (['bien', 'mal'].includes(b) && ['très', 'trop', 'si', 'assez'].includes(lower(word(i - 2))));
      if (!afterDet && !afterIntensifier) continue;
      // « la » et « les » pronoms (« il la reforme ») : sujet clitique juste avant.
      if (['la', 'les', "l'", 'le'].includes(b) && CLITIC_CONTEXT.has(lower(word(i - 2)))) continue;
      const wanted = afterDet ? (a: Analysis) => nominal(a) : (a: Analysis) => pastParticiple(a) || a.pos === 'adjective';
      const fixes = [...new Set(accented(target.text))].filter((c) => analysesOf(lexicon, c).some(wanted));
      if (fixes.length !== 1) continue;
      push(target, fixes[0]!, 'ACCENT_VERBE', { fr: `Accent oublié : « ${fixes[0]} ».`, en: `Missing accent: “${fixes[0]}”.` }, { fr: 'Accent', en: 'Accent' });
      hits[hits.length - 1]!.confident = false;
    }
    // Faute de frappe qui donne un mot existant de la mauvaise nature (« rien ne proue » → « prouve »,
    // « il manfe » … ) : après un sujet clitique ou « ne », il faut un verbe ou un pronom ; après un
    // déterminant sans ambiguïté, un nom. On propose le seul mot voisin (une lettre) qui convient.
    const already = new Set(hits.map((h) => h.offset));
    const SUBJECT_PERSON: Record<string, [number, string] | undefined> = { je: [1, 's'], "j'": [1, 's'], il: [3, 's'], on: [3, 's'], ils: [3, 'p'], ne: undefined, "n'": undefined };
    const NOT_VERB_OK = new Set(['point', 'guère', 'nul', 'nulle', 'aucun', 'aucune', 'personne', 'ni', 'plus', 'pas', 'jamais', 'rien', 'que', "qu'", 'même', 'seul', 'seule', 'aussi', 'donc', 'pourtant', 'certes', 'alors']);
    const STRICT_DETERMINERS = new Set(['un', 'une', 'du', 'au', 'aux', 'cette', 'cet', 'mon', 'ton', 'ma', 'ta', 'mes', 'tes', 'notre', 'votre', 'nos', 'vos', 'leurs', 'quelques', 'plusieurs', 'chaque']);
    const nounLike = (a: Analysis) => nominal(a) || pastParticiple(a);
    for (let i = 1; i < tokens.length; i++) {
      const target = word(i);
      const before = word(i - 1);
      if (!target || !before || target.elided || !glued(before, target) || already.has(target.start)) continue;
      if (!/^\p{Ll}{3,}$/u.test(target.text)) continue;
      const b = lower(before);
      const analyses = of(target);
      if (!analyses.length) continue;
      let fits: (a: Analysis) => boolean;
      let subId = '';
      if (b in SUBJECT_PERSON) {
        // « l'on », « qu'on » : toujours sujet. « Il » de « Louis Il » : non vu (majuscule ignorée ensuite).
        if (NOT_VERB_OK.has(target.text) || !analyses.every((a) => a.pos === 'noun' || a.pos === 'adjective')) continue;
        if (ctx.text.slice(target.end, target.end + 1) === '-' || ctx.text.slice(before.end, before.end + 1) === '-') continue;
        const person = SUBJECT_PERSON[b];
        fits = (a) => finite(a) && a.mood !== 'imperative' && (!person || ((a.person === person[0] || !a.person) && (a.number === person[1] || !a.number)));
        subId = 'FRAPPE_VERBE';
      } else if (STRICT_DETERMINERS.has(b)) {
        if (!analyses.every(finite)) continue;
        fits = nounLike;
        subId = 'FRAPPE_NOM';
      } else continue;
      // Le voisin le plus courant (indice de fréquence Grammalecte) dans la bonne nature, s'il
      // l'emporte nettement sur les autres et n'est pas plus rare que le mot écrit.
      const own = Math.max(...analyses.map((a) => a.frequency ?? 0));
      const ranked = [...new Set(nearWords(target.text))]
        .map((c) => ({ c, f: Math.max(-1, ...analysesOf(lexicon, c).filter(fits).map((a) => a.frequency ?? 0)) }))
        .filter((x) => x.f >= 0)
        .sort((x, y) => y.f - x.f);
      const best = ranked[0];
      if (!best || best.f < 5 || best.f < own || (ranked[1] && ranked[1].f >= best.f - 1)) continue;
      const fixes = [best.c];
      push(target, fixes[0]!, subId, { fr: `« ${target.text} » ne convient pas ici : « ${fixes[0]} » ?`, en: `Did you mean “${fixes[0]}”?` }, { fr: 'Faute de frappe ?', en: 'Typo?' });
      hits[hits.length - 1]!.confident = false;
    }
    // Mot existant mais rarissime, à une lettre d'un mot très courant (« les meures » → « mesures »,
    // « un miliaire » → « militaire ») : faute de frappe probable. Indice de fréquence Grammalecte ;
    // le voisin doit dominer nettement tous les autres. Jamais de correction automatique.
    const flagged = new Set(hits.map((h) => h.offset));
    const freqOf = (w: string) => Math.max(-1, ...analysesOf(lexicon, w).map((a) => a.frequency ?? -1));
    for (let i = 0; i < tokens.length; i++) {
      const target = word(i);
      if (!target || target.elided || flagged.has(target.start) || !/^\p{Ll}{4,}$/u.test(target.text)) continue;
      const own = freqOf(target.text);
      if (own < 0 || own > 4) continue;
      // Mot refusé par le dictionnaire (« travails ») : l'orthographe s'en charge.
      if (ctx.speller && !ctx.speller.isCorrect(target.text)) continue;
      // « a été actée » : un participe rare, à sa place derrière l'auxiliaire.
      if (/^(?:été|est|sont|être|a|ont|avait|avaient|ayant|avoir|était|étaient)$/u.test(lower(word(i - 1))) && analysesOf(lexicon, target.text).some((a) => a.mood === 'participle')) continue;
      // Passage étranger ou nom propre voisin : on ne juge pas.
      if ([word(i - 1), word(i + 1)].some((n) => n && /^\p{Lu}/u.test(n.text) && i > 0 && n === word(i + 1))) continue;
      let best = -1;
      let bestWord = '';
      let second = -1;
      for (const c of new Set(nearWords(target.text))) {
        if (c === target.text) continue;
        const f = freqOf(c);
        if (f > best) {
          second = best;
          best = f;
          bestWord = c;
        } else if (f > second) second = f;
      }
      const strong = (own <= 3 && best >= 7) || (own <= 4 && best >= 8);
      if (!strong || second > best - 1) continue;
      // La faute de frappe donne un mot de la même place : même catégorie, même nombre, et pas une forme de la même famille.
      const written = analysesOf(lexicon, target.text);
      const fits = analysesOf(lexicon, bestWord).some((b) => written.some((a) => a.pos === b.pos && (a.number === b.number || a.number === 'i' || b.number === 'i') && a.mood === b.mood));
      if (!fits || target.text.startsWith(bestWord.slice(0, Math.max(5, bestWord.length - 1)))) continue;
      push(target, bestWord, 'FRAPPE_RARE', { fr: `« ${target.text} » est rare ici : vouliez-vous écrire « ${bestWord} » ?`, en: `Did you mean “${bestWord}”?` }, { fr: 'Faute de frappe ?', en: 'Typo?' });
      hits[hits.length - 1]!.confident = false;
    }
    // « ces gens-la » → « gens-là » (pas « donne-la » : impératif).
    for (const tok of tokens) {
      if (tok.kind !== 'word') continue;
      const m = /^(\p{L}+)-la$/u.exec(tok.text);
      if (!m) continue;
      const head = of({ ...tok, text: m[1]! });
      if (!head.length || !head.every((a) => a.pos === 'noun' || a.pos === 'pronoun') || head.some((a) => a.pos === 'pronoun' && !['celle', 'celui', 'ceux', 'celles'].includes(m[1]!.toLowerCase()))) continue;
      push(tok, `${m[1]}-là`, 'TIRET_LA', { fr: `On écrit « ${m[1]}-là », avec un accent.`, en: `Write “${m[1]}-là”.` }, { fr: 'Accent', en: 'Accent' });
    }
    hits.push(...genderAgreementHits(ctx, lexicon));
    // Le groupe nominal et le sujet, quand ils sont reconnus, tranchent mieux que les mots voisins.
    const group = groupAgreementHits(ctx, lexicon);
    const fix = new Map(group.map((h) => [h.offset, h.replacements[0]]));
    const kept = hits.filter((h) => !fix.has(h.offset) || fix.get(h.offset) === h.replacements[0]);
    const same = new Set(kept.map((h) => h.offset));
    return [...kept, ...group.filter((h) => !same.has(h.offset))];
  },
};
