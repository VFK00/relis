/**
 * Confusions courantes du français : mots de même son (« tout les jours », « il a était », « c'est moi
 * qui a ») et accords de mots particuliers (« deux cent euros », « des robes marrons »). Chaque cas
 * exige un contexte qui tranche ; sans lui, on se tait.
 */
import type { Analysis, Lexicon } from '../lexicon/lexicon.ts';
import type { Token } from '../text/tokenize.ts';
import { otherNumber } from './fr-accord.ts';
import { finite, imperative, infinitive, inflect, isVerb, participleOf, pastParticiple, viewOf, type View } from './fr-view.ts';
import { preserveCase, t, type Rule, type RuleContext, type RuleHit } from './types.ts';

type Words = ReadonlySet<string>;
const words = (list: string): Words => new Set(list.split(' '));

const PERSONS = words("je j' tu il elle on nous vous ils elles");
const AVOIR = words('ai as a avons avez ont avais avait avions aviez avaient aurai auras aura aurons aurez auront aurais aurait aurions auriez auraient aie ait aient avoir ayant eu');
const ETRE = words('suis es est sommes êtes sont étais était étions étiez étaient serai seras sera serons serez seront serais serait serions seriez seraient sois soit soyons soyez soient être été fut furent');
const ETRE_PLURAL = words('sommes êtes sont étions étiez étaient serons serez seront serions seriez seraient furent soient soyons soyez');
const NEGATIONS = words('pas plus jamais rien que guère aucun aucune personne point nul nulle ni nullement goutte mot aucunement qu\' cesse');
const TOUT_DET = words('les ces mes tes ses nos vos leurs');
const NATIONS = words('français anglais allemands italiens espagnols américains chinois japonais russes belges suisses portugais marocains algériens tunisiens canadiens québécois réunionnais mauriciens malgaches africains européens grecs turcs polonais brésiliens indiens parisiens bretons corses françaises allemandes italiennes espagnoles américaines');
const COUNTABLE = words('personne problème ami amie question euro jour heure année erreur faute livre voiture idée enfant homme femme client cliente film ville projet élève étudiant fille garçon site produit exemple document fichier message détail');
const DROP_S: Record<string, string> = { a: 'ai|as', est: 'suis|es', va: 'vais|vas', fait: 'fais|fais', peut: 'peux|peux', veut: 'veux|veux', doit: 'dois|dois', sait: 'sais|sais', dit: 'dis|dis', prend: 'prends|prends', met: 'mets|mets', vient: 'viens|viens', voit: 'vois|vois', avait: 'avais|avais', était: 'étais|étais', sera: 'serai|seras', aura: 'aurai|auras' };
const VERBAL_ADJECTIVE: Record<string, string> = { fatiguant: 'fatigant', intriguant: 'intrigant', provoquant: 'provocant', convainquant: 'convaincant', suffoquant: 'suffocant', excellant: 'excellent', négligeant: 'négligent', convergeant: 'convergent', divergeant: 'divergent', influant: 'influent', équivalant: 'équivalent' };
/** Noms suivis d'une complétive : « l'idée que j'ai oublié » n'est pas une relative. */
const THAT_NOUNS = words('fait idée preuve impression sensation certitude nouvelle peur condition chance fois époque façon manière raison conviction hypothèse thèse information crainte espoir vérité avis mesure sorte point moment jour temps occasion sentiment croyance rumeur garantie assurance promesse annonce confirmation bruit doute souvenir évidence illusion théorie possibilité probabilité date heure année nuit semaine soir matin seconde minute cas prétexte sens signe déclaration affirmation supposition indication constat regret explication opinion assertion pensée honte joie vision');
const TELL_VERBS = words('prévenir informer avertir persuader convaincre assurer rappeler dire demander annoncer aviser');
const NO_COD = words('pouvoir devoir vouloir falloir savoir faire laisser coûter valoir peser courir durer dormir vivre régner parler plaire succéder permettre dire croire penser espérer eu être avoir');
const SELF_COD = words('laver brosser casser couper brûler tordre essuyer teindre maquiller ronger gratter mordre fouler offrir acheter payer donner partager arracher frotter');

export const frenchConfusionsRule: Rule = {
  id: 'FR_CONFUSIONS',
  description: { fr: 'Mots confondus et accords particuliers (« tout les jours », « il a était », « c’est moi qui a », « deux cent euros »)', en: 'French: commonly confused words and special agreements' },
  category: 'CONFUSED_WORDS',
  issueType: 'misspelling',
  languages: ['fr'],
  check(ctx) {
    return ctx.lexicon ? confusionHits(ctx, ctx.lexicon) : [];
  },
};

function confusionHits(ctx: RuleContext, lexicon: Lexicon): RuleHit[] {
  const v = viewOf(ctx, lexicon);
  const { tokens } = v;
  const hits: RuleHit[] = [];
  const push = (from: number, to: number, fixes: Array<string | undefined>, subId: string, why: string, sure = true): void => {
    const first = tokens[from]!;
    const written = ctx.text.slice(first.start, tokens[to]!.end);
    const replacements = [...new Set(fixes.filter((f): f is string => Boolean(f)).map((f) => preserveCase(written, f.replace(/’/gu, ctx.apostrophe))))].filter((f) => f !== written);
    if (!replacements.length || hits.some((h) => h.offset < tokens[to]!.end && first.start < h.offset + h.length)) return;
    hits.push({
      offset: first.start, length: written.length, subId, confident: sure && replacements.length === 1, replacements,
      message: t({ fr: why.replace('{r}', replacements[0]!), en: `Did you mean “${replacements[0]}”?` }, ctx.base),
      shortMessage: t({ fr: 'Confusion', en: 'Confusion' }, ctx.base),
    });
  };
  for (let i = 0; i < tokens.length; i++) {
    if (!v.word(i)) continue;
    const l = v.low(i);
    homophones(v, i, l, push);
    fixedPhrases(v, i, l, push);
    persons(v, i, l, push);
    agreements(ctx, v, i, l, push);
    participles(v, i, l, push);
  }
  return hits;
}

type Push = (from: number, to: number, fixes: Array<string | undefined>, subId: string, why: string, sure?: boolean) => void;
const isNoun = (a: Analysis): boolean => a.pos === 'noun';
const ends = (v: View, i: number): boolean => !v.word(i) && v.tokens[i]?.kind !== 'number';
const pure = (an: Analysis[], keep: (a: Analysis) => boolean): boolean => an.length > 0 && an.every(keep);
const back = (v: View, i: number, n: number, set: Words): boolean => {
  const [from] = v.sentence(i);
  for (let q = i - 1; q >= Math.max(from, i - n); q--) if (set.has(v.low(q))) return true;
  return false;
};
const lemmaBack = (v: View, i: number, n: number, set: Words): boolean => {
  const [from] = v.sentence(i);
  for (let q = i - 1; q >= Math.max(from, i - n); q--) if (v.of(q).some((a) => isVerb(a) && set.has(a.lemma))) return true;
  return false;
};

function homophones(v: View, i: number, l: string, push: Push): void {
  const at = (n: number): string => v.low(i + n);
  // « tout les jours », « toute les semaines », mais « tout les oppose ».
  if ((l === 'tout' || l === 'toute') && !['avant', 'après', 'du', 'pas', 'est', 'par', 'malgré', 'le', 'un'].includes(v.low(i - 1)) && TOUT_DET.has(at(1)) && v.glued(i)) {
    let k = i + 2;
    if (v.of(k).some((a) => a.pos === 'adjective') && v.of(k + 1).some((a) => isNoun(a) && a.number === 'p')) k++;
    const noun = v.of(k).find((a) => isNoun(a) && a.number !== 's');
    if (noun && !v.of(i + 2).some((a) => finite(a) && a.person === 3 && a.number === 's')) push(i, i, [noun.gender === 'f' ? 'toutes' : 'tous'], 'TOUT_TOUS', 'Devant un nom au pluriel : « {r} ».');
    else if (/^(?:deux|trois|quatre)$/u.test(at(2))) push(i, i, l === 'toute' ? ['toutes'] : ['tous', 'toutes'], 'TOUT_TOUS', 'Devant un pluriel : « {r} ».');
  }
  if (l === 'tous' && at(1) === 'le' && at(2) === 'monde' && !['même', 'entier'].includes(at(3))) push(i, i, ['tout'], 'TOUT_TOUS', 'L’expression est « {r} le monde ».');
  // « leur enfants »
  if (l === 'leur' && v.plain(i + 1) && v.glued(i)) {
    const an = v.of(i + 1);
    const nounNext = v.of(i + 2);
    if (pure(an, (a) => isNoun(a) && a.number === 'p') || (pure(an, (a) => a.pos === 'adjective' && a.number === 'p') && pure(nounNext, (a) => (isNoun(a) || a.pos === 'adjective') && a.number === 'p') && nounNext.some(isNoun))) push(i, i, ['leurs'], 'LEUR_LEURS', 'Devant un pluriel : « {r} ».');
  }
  // « il ma dit », « tu la vu », « on ta volé »
  if (['ma', 'ta', 'la'].includes(l) && !['lui', 'leur'].includes(at(1)) && v.word(i - 1) && v.glued(i - 1) && v.glued(i)) {
    const p = v.low(i - 1);
    const an = v.of(i + 1);
    const participle = an.some((a) => pastParticiple(a) && a.gender !== 'f' && a.number !== 'p') && !an.some((a) => isNoun(a) && a.gender !== 'm') && !(l === 'la' && an.some((a) => finite(a) && !a.inverted));
    if (participle && (['il', 'elle', 'on', 'qui', 'cela', 'ça'].includes(p) || (l === 'la' && ['tu', 'je'].includes(p)))) push(i, i, [`${l[0]}’${p === 'tu' ? 'as' : p === 'je' ? 'ai' : 'a'}`], 'MA_M_A', 'Pronom et auxiliaire : « {r} ».');
  }
  if (l === 'les' && at(1) !== 'lui' && ['je', 'tu', 'il', 'elle', 'on'].includes(v.low(i - 1)) && pure(v.of(i + 1).filter((a) => !a.inverted), (a) => pastParticiple(a) || (a.pos !== 'verb' && !finite(a) && v.of(i + 1).some(pastParticiple)))) push(i, i, [`les ${v.low(i - 1) === 'je' ? 'ai' : v.low(i - 1) === 'tu' ? 'as' : 'a'}`], 'MA_M_A', 'Il manque l’auxiliaire : « {r} ».', false);
  // « il ses trompé », « leurs dire »
  if (l === 'ses' && ['il', 'elle', 'on', 'qui'].includes(v.low(i - 1)) && v.of(i + 1).some(pastParticiple) && !v.of(i + 1).some((a) => a.number === 'p')) push(i, i, ['s’est'], 'SES_S_EST', 'Pronom et auxiliaire : « {r} ».');
  if (l === 'leurs' && v.of(i + 1).some(infinitive) && (v.of(i - 1).some((a) => isVerb(a)) || ['de', 'pour', 'à', 'sans', 'quoi'].includes(v.low(i - 1)))) push(i, i, ['leur'], 'LEUR_LEURS', 'Devant un verbe, « {r} » est un pronom invariable.');
  // « il a était malade »
  if (['était', 'étais', 'étaient'].includes(l) && [1, 2].some((n) => AVOIR.has(v.low(i - n)) && v.low(i - n) !== 'eu' && (n === 1 || v.adverb(i - 1)))) push(i, i, ['été'], 'ETAIT_ETE', 'Après « avoir », le participe : « {r} ».');
  // « on n'a mangé »
  // « on n'aurait pu dire » : négation littéraire sans « pas ».
  if (l === "n'" && v.low(i - 1) === 'on' && AVOIR.has(at(1)) && !['pu', 'su', 'osé', 'cessé'].includes(at(2))) {
    const [from, to] = v.sentence(i);
    let negated = false;
    for (let q = from; q < to; q++) if (NEGATIONS.has(v.low(q))) negated = true;
    if (!negated && v.of(i + 2).some(pastParticiple)) push(i - 1, i + 1, [`on ${at(1)}`], 'ON_N_A', 'Sans négation dans la phrase : « {r} ».', false);
  }
  if (l === "s'" && at(1) === 'est' && at(2) === 'ce' && ['que', "qu'"].includes(at(3)) && PERSONS.has(v.low(i - 1))) push(i, i + 1, ['sait'], 'SEST_SAIT', 'Verbe « savoir » : « {r} ce que ».');
  if (l === 'avoir' && at(1) === 'avec' && ['rien', 'à'].includes(v.low(i - 1))) push(v.low(i - 1) === 'à' ? i - 1 : i, i, ['à voir'], 'A_VOIR', 'L’expression est « n’avoir rien {r} avec ».');
  if (['due', 'dus', 'dues', 'du'].includes(l) && AVOIR.has(v.low(i - 1)) && pure(v.of(i + 1), infinitive)) push(i, i, ['dû'], 'DU_PARTICIPE', 'Participe de « devoir », invariable devant un infinitif : « {r} ».');
  if (l === 'du' && ['à', 'au', 'aux'].includes(at(1)) && ['est', 'sont', 'était', 'été', 'être', 'probablement', 'principalement'].includes(v.low(i - 1))) push(i, i, v.low(i - 2) === "c'" ? ['dû'] : ['dû', 'due'], 'DU_PARTICIPE', 'Participe de « devoir » : « {r} à ».');
  if (l === 'tant' && ((['est', 'grand'].includes(v.low(i - 1)) && ['il', 'est'].includes(v.low(i - 2)) && ['de', "d'", 'que', "qu'"].includes(at(1))) || (['en', 'même'].includes(v.low(i - 1)) && ['temps', 'en'].includes(v.low(i - 2)) && !(v.low(i - 1) === 'en' && v.low(i - 2) === 'en')))) push(i, i, ['temps'], 'TANT_TEMPS', 'La durée ou le moment : « {r} ».');
  if (l === 'hors' && (v.opens(i) || v.tokens[i - 1]?.text === ',') && PERSONS.has(at(1)) && v.of(i + 2).some((a) => finite(a) || a.pos === 'pronoun' || a.pos === 'adverb')) push(i, i, ['or'], 'HORS_OR', 'Pour relier deux idées, la conjonction : « {r} ».');
  if (l === 'or' && v.tokens[i - 1]?.text === ',' && /^(?:lui|moi|toi|elle|eux|elles)$/u.test(at(1)) && ends(v, i + 2)) push(i, i, ['hors'], 'HORS_OR', 'Pour une exception : « {r} ».', false);
  if (l === 'quant' && ['est-ce', 'est'].includes(at(1))) push(i, i, ['quand'], 'QUANT_QUAND', 'Pour le temps : « {r} ».');
  if (l === 'la' && ['bas', 'haut'].includes(at(1)) && v.glued(i) && ends(v, i + 2)) push(i, i + 1, [`là-${at(1)}`], 'LA_BAS', 'On écrit « {r} ».');
  if (l === 'où' && ['du', 'de', 'un', 'une', 'des', 'le', 'la'].includes(at(1)) && v.low(i - 2) === at(1) && v.of(i - 1).some(isNoun) && v.of(i + 2).some(isNoun) && ends(v, i + 3)) push(i, i, ['ou'], 'OU_CHOIX', 'Pour un choix, sans accent : « {r} ».');
  if (l === 'mur' && ['est', 'trop', 'très', 'assez', 'bien', 'était'].includes(v.low(i - 1)) && ends(v, i + 1)) push(i, i, ['mûr'], 'MUR_MUR', 'À maturité : « {r} ».');
  if (l === 'sur' && at(1) === 'de' && [1, 2].some((n) => ETRE.has(v.low(i - n)) && (n === 1 || v.adverb(i - 1))) && (/^(?:moi|toi|lui|elle|soi|nous|vous|eux|elles|rien)$/u.test(at(2)) || pure(v.of(i + 2), infinitive))) push(i, i, ['sûr'], 'SUR_SUR', 'Certain : « {r} de ».');
  if (l === 'voire' && (['faut', 'va', 'pour', 'à', 'de', 'peut', 'faire', 'laisser', 'vais', 'veux', 'veut', 'aller', 'peux', 'viens'].includes(v.low(i - 1)))) push(i, i, ['voir'], 'VOIR_VOIRE', 'Le verbe : « {r} ».');
  if (l === 'voir' && v.tokens[i - 1]?.text === ',' && (at(1) === 'même' || (v.of(i + 1).some((a) => a.pos === 'adjective' || pastParticiple(a)) && !/^(?:annexes?|suite|tableaux?|figures?|cartes?|notes?|photos?|plus|aussi|ci-.+|page)$/u.test(at(1)) && ends(v, i + 2) && v.of(i - 2).some((a) => a.pos === 'adjective' || pastParticiple(a))))) push(i, i, ['voire'], 'VOIR_VOIRE', '« Et même » : « {r} ».');
  if (/^rod(?:e|es|ent|ait|aient|er|ant)$/u.test(l) && /^(?:autour|dans|près|sur|la|aux|en)$/u.test(at(1)) && !(l === 'rode' && /^(?:la|en)$/u.test(at(1)) && v.low(i + 2) !== 'nuit')) push(i, i, [l.replace('rod', 'rôd')], 'RODER_RODER', 'Errer : « {r} ». « Roder », c’est mettre au point.');
}

function fixedPhrases(v: View, i: number, l: string, push: Push): void {
  const at = (n: number): string => v.low(i + n);
  const de = ['de', "d'"].includes(at(1));
  if ((l === 'ballade' && (v.low(i - 1) === 'en' || (['une', 'la', 'belle', 'petite'].includes(v.low(i - 1)) && (/^(?:à|en|dans|au|sur|avec)$/u.test(at(1)) || lemmaBack(v, i, 4, words('partir aller faire'))))) && !lemmaBack(v, i, 5, words('chanter composer écrire jouer'))) || (l === 'ballades' && lemmaBack(v, i, 4, words('faire partir')))) push(i, i, [l.replace('ll', 'l')], 'BALADE', 'La promenade : « {r} ». La « ballade » est une chanson ou un poème.');
  if (l === 'balade' && lemmaBack(v, i, 5, words('chanter composer écouter'))) push(i, i, ['ballade'], 'BALADE', 'La chanson ou le poème : « {r} ».');
  if (l === 'différent' && /^(?:un|leur|ce|notre|votre|son|le|mon)$/u.test(v.low(i - 1)) && /^(?:avec|entre|opposant|commercial|familial|territorial|frontalier)$/u.test(at(1))) push(i, i, ['différend'], 'DIFFEREND', 'Un désaccord : « {r} ».');
  if (l === 'différend' && [1, 2].some((n) => ETRE.has(v.low(i - n)))) push(i, i, ['différent'], 'DIFFEREND', 'L’adjectif : « {r} ».');
  if (l === 'fonds' && v.low(i - 1) === 'le' && ['du', 'de'].includes(at(1)) && /^(?:problème|couloir|jardin|trou|lac|verre|puits|ravin|tiroir|sac|terrain)$/u.test(['la', "l'"].includes(at(2)) ? at(3) : at(2))) push(i, i, ['fond'], 'FOND_FONDS', 'La partie la plus basse ou l’essentiel : « {r} ».');
  if (l === 'fond' && de && /^(?:investissement|commerce|pension|garantie|roulement|solidarité|dotation|placement|secours|prévoyance|développement)$/u.test(at(2))) push(i, i, ['fonds'], 'FOND_FONDS', 'Un capital s’écrit avec un « s » : « {r} ».');
  if (l === 'golf' && ['du', 'de', "d'"].includes(at(1)) && /^(?:mexique|gascogne|guinée|aden|bengale|morbihan|lion|californie|oman|corinthe|finlande|botnie|thaïlande|tonkin|porto)$/u.test(at(2) === "l'" ? at(3) : at(2)) && v.low(i - 1) !== 'terrain') push(i, i, ['golfe'], 'GOLF_GOLFE', 'La baie : « {r} ». Le « golf » est un sport.');
  if (l === 'golf' && at(1) === 'persique') push(i, i, ['golfe'], 'GOLF_GOLFE', 'La baie : « {r} ». Le « golf » est un sport.');
  if (l === 'golfe' && ((v.low(i - 1) === 'au' && lemmaBack(v, i, 3, words('jouer'))) || (v.low(i - 1) === 'de' && /^(?:terrain|parcours|club|balle|joueur|joueuse|tournoi|sac)s?$/u.test(v.low(i - 2))))) push(i, i, ['golf'], 'GOLF_GOLFE', 'Le sport : « {r} ».');
  if (l === 'plutôt' && at(1) === 'que' && /^(?:prévu|prévus|prévue|prévues|d'habitude|convenu|attendu)$/u.test(at(2))) push(i, i, ['plus tôt'], 'PLUS_TOT', 'Contraire de « plus tard » : « {r} ».');
  if (l === 'plutôt' && ((v.low(i - 1) === 'le' && at(1) === 'possible') || (v.low(i - 1) === 'au' && ends(v, i + 1)) || (/^(?:jours?|mois|heures?|ans|années?|minutes?|semaines?)$/u.test(v.low(i - 1)) && ends(v, i + 1)))) push(i, i, ['plus tôt'], 'PLUS_TOT', 'Contraire de « plus tard » : « {r} ».');
  if (l === 'plus' && at(1) === 'tôt' && lemmaBack(v, i, 1, words('préférer')) && ['le', 'la', "l'", 'un', 'une', 'du', 'de'].includes(at(2))) push(i, i + 1, ['plutôt'], 'PLUS_TOT', 'Pour une préférence : « {r} ».');
  if (/^poses?$/u.test(l) && v.word(i - 1) && /^(?:une|la|petite|courte|des|en|les|longue)$/u.test(v.low(i - 1)) && (/^(?:café|déjeuner|cigarette|goûter|midi|clope)$/u.test(at(1)) || (at(1) === 'de' && /^(?:minutes?|heures?)$/u.test(at(3))) || (at(1) === 'de' && v.tokens[i + 2]?.kind === 'number'))) push(i, i, [l.replace('pose', 'pause')], 'POSE_PAUSE', 'L’arrêt momentané : « {r} ».');
  if (/^(?:tache|taches)$/u.test(l) && (/^(?:difficiles?|ardues?|ménagères?|administratives?|délicates?|quotidiennes?|lourdes?|complexes?|répétitives?|domestiques?)$/u.test(at(1)) || lemmaBack(v, i, 3, words('accomplir remplir confier assigner exécuter effectuer déléguer')))) push(i, i, [l.replace('tache', 'tâche')], 'TACHE', 'Le travail à faire : « {r} ».');
  if (/^(?:tâche|tâches)$/u.test(l) && de && /^(?:vin|café|sang|graisse|encre|naissance|rousseur|peinture|gras|rouille|huile|sauce|boue|chocolat)$/u.test(at(2))) push(i, i, [l.replace('tâche', 'tache')], 'TACHE', 'La salissure ou la marque : « {r} ».');
  if (l === 'tacher' && at(1) === 'de' && pure(v.of(i + 2), infinitive)) push(i, i, ['tâcher'], 'TACHE', 'S’efforcer : « {r} de ».');
  if (l === "d'" && at(1) === 'avantage' && !/^(?:pas|plus|peu|point|jamais|beaucoup|aucun|sorte|absence|type|genre)$/u.test(v.low(i - 1)) && !v.of(i - 1).some(isNoun) && (ends(v, i + 2) || ['que', 'de', "qu'", 'et'].includes(at(2)))) push(i, i + 1, ['davantage'], 'DAVANTAGE', 'Pour « plus », en un mot : « {r} ».');
  if (['quoique', "quoiqu'"].includes(l) && ((at(2) === 'en' && at(3) === 'soit') || (PERSONS.has(at(1)) && /^(?:arrive|advienne|fasse|fasses|fassent|dise|dises|disent|fassiez|disiez)$/u.test(at(2)) && ends(v, i + 3)))) push(i, i, [l === 'quoique' ? 'quoi que' : 'quoi qu’'], 'QUOI_QUE', '« Quelle que soit la chose que » : « {r} », en deux mots.');
  if (l === 'quoi' && ["qu'", 'que'].includes(at(1)) && PERSONS.has(at(2)) && ['soit', 'sois', 'soient'].includes(at(3)) && v.of(i + 4).length > 0 && v.of(i + 4).every((a) => a.pos === 'adjective' || pastParticiple(a) || isNoun(a)) && v.of(i + 4).some((a) => a.pos === 'adjective')) push(i, i + 1, [at(1) === 'que' ? 'quoique' : 'quoiqu’'], 'QUOI_QUE', '« Bien que » : « {r} », en un mot.');
  if (l === 'aussi' && at(1) === 'tôt' && pure(v.of(i + 2).filter((a) => !a.inverted), pastParticiple)) push(i, i + 1, ['aussitôt'], 'AUSSITOT', '« Dès que » : « {r} », en un mot.');
  if (/^sceaux?$/u.test(l) && ['de', "d'", 'à'].includes(at(1)) && /^(?:eau|sable|peinture|plage|glace|champagne|lait|glaçons)$/u.test(at(2))) push(i, i, [l.replace('sceau', 'seau')], 'SEAU', 'Le récipient : « {r} ».');
  if (l === 'tribu' && ['à', 'au', 'aux'].includes(at(1)) && lemmaBack(v, i, 5, words('payer verser'))) push(i, i, ['tribut'], 'TRIBUT', 'Ce que l’on paie : « {r} ».');
  if (l === 'dessin' && v.low(i - 1) === 'à' && (v.of(i - 2).some((a) => isVerb(a)) || v.adverb(i - 2)) && !v.of(i - 2).some(isNoun) && ends(v, i + 1)) push(i, i, ['dessein'], 'DESSEIN', 'Exprès, « à {r} ».');
  if (/^éminente?s?$/u.test(l) && ((ETRE.has(v.low(i - 1)) && /^(?:danger|péril|départ|mort|arrivée|menace|catastrophe|guerre|attaque)$/u.test(v.low(i - 2))) || /^(?:danger|péril|départ|mort|arrivée|menace|catastrophe|attaque)$/u.test(v.low(i - 1)))) push(i, i, [l.replace('émi', 'immi')], 'IMMINENT', 'Tout proche : « {r} ». « Éminent » veut dire remarquable.');
  if (/^repaires?$/u.test(l) && v.low(i - 1) === 'de' && /^points?$/u.test(v.low(i - 2))) push(i, i, ['repère'], 'REPERE', 'La marque : « point de {r} ».');
  if (/^repères?$/u.test(l) && ['de', 'des'].includes(at(1)) && /^(?:brigands|voleurs|bandits|pirates|malfrats|contrebandiers|loups|gangsters)$/u.test(at(2))) push(i, i, [l.replace('repère', 'repaire')], 'REPERE', 'La cachette : « {r} ».');
  if (l === 'file' && v.low(i - 1) === 'au' && ['du', 'des', 'de', "d'"].includes(at(1))) push(i, i, ['fil'], 'AU_FIL', 'L’expression est « au {r} de ».');
  if (l === 'acquis' && v.low(i - 1) === 'par' && at(1) === 'de' && at(2) === 'conscience') push(i, i, ['acquit'], 'ACQUIT', 'L’expression est « par {r} de conscience ».');
  if (/^ser(?:ai|ais|ait|ez|iez|ions|aient|a|ons|ont)$/u.test(l) && at(1) === 'gré' && /^(?:vous|te|t'|lui|leur|nous|me|m')$/u.test(v.low(i - 1))) push(i, i, [l === 'serez' && v.low(i - 2) === 'je' ? 'saurais' : l.replace('ser', 'saur')], 'SAVOIR_GRE', 'L’expression est « savoir gré » : « {r} gré ».');
  if (l === 'faut' && at(1) === 'mieux' && /^(?:partir|attendre|rester|être|avoir|aller|arrêter|éviter|laisser|ne|que|s'|se)$/u.test(at(2))) push(i, i, ['vaut'], 'VAUT_MIEUX', 'Pour une préférence, le verbe « valoir » : « {r} mieux ».', false);
  if (l === 'quel' && at(1) === 'que' && /^(?:chose|part|temps)$/u.test(at(2))) push(i, i + 1, ['quelque'], 'QUELQUE', 'En un mot : « {r} ».');
  if (l === 'peut' && at(1) === 'être' && v.opens(i) && (/-(?:il|elle|on|ils|elles|je|tu|nous|vous|ce)$/u.test(at(2)) || (v.of(i + 2).length > 0 && !v.of(i + 2).some((a) => pastParticiple(a) || ['adjective', 'determiner', 'preposition', 'noun', 'adverb', 'conjunction'].includes(a.pos ?? ''))))) push(i, i + 1, ['peut-être'], 'PEUT_ETRE', 'Pour « il se peut », avec un trait d’union : « {r} ».');
  if (l === 'peut-être' && ['il', 'elle', 'on', 'cela', 'ça'].includes(v.low(i - 1)) && v.glued(i - 1) && v.word(i + 1) && !v.of(i + 1).some((a) => finite(a) || a.pos === 'pronoun') && v.low(i - 2) !== '-') push(i, i, ['peut être'], 'PEUT_ETRE', 'Ici « pouvoir » et « être » : « {r} », sans trait d’union.');
  if (l === 'près' && ((['à', 'pour'].includes(at(1)) && pure(v.of(i + 2), infinitive)) && [1, 2].some((n) => ETRE.has(v.low(i - n))))) {
    const plural = [1, 2].some((n) => ETRE_PLURAL.has(v.low(i - n)));
    push(i, i, plural ? ['prêts', 'prêtes'] : ['prêt', 'prête'], 'PRET_PRES', 'Disposé, préparé : « {r} ».');
  }
  if (/^prêts?$/u.test(l) && ['de', 'du', 'des', "d'"].includes(at(1)) && at(2) !== 'avance' && ((ETRE.has(v.low(i - 1)) && !v.of(i + 2).some(infinitive)) || (v.tokens[i + 2]?.kind === 'number' && !v.of(i - 1).some((a) => a.pos === 'determiner' || a.pos === 'numeral' || isNoun(a) || a.pos === 'adjective')))) push(i, i, ['près'], 'PRET_PRES', 'La proximité : « {r} de ».');
  if (l === 'argents' && ['sans', "d'", "l'"].includes(v.low(i - 1))) push(i, i, ['argent'], 'ARGENT', 'La monnaie est toujours au singulier : « {r} ».');
}

function persons(v: View, i: number, l: string, push: Push): void {
  const at = (n: number): string => v.low(i + n);
  // « c'est moi qui a », « toi qui peut »
  if (l === 'qui' && ['moi', 'toi', 'nous', 'vous'].includes(v.low(i - 1)) && (v.opens(i - 1) || /^(?:est|était|sera|que|qu'|et|ou)$/u.test(v.low(i - 2)) || v.tokens[i - 2]?.text === ',')) {
    let k = i + 1;
    while (["n'", 'ne', 'le', 'la', 'les', "l'", 'lui', 'leur', 'y', 'en'].includes(v.low(k)) && k < i + 3) k++;
    const who = v.low(i - 1);
    const forms = DROP_S[v.low(k)]?.split('|');
    const plural: Record<string, [string, string]> = { a: ['avons', 'avez'], ont: ['avons', 'avez'], est: ['sommes', 'êtes'], sont: ['sommes', 'êtes'], avait: ['avions', 'aviez'], avaient: ['avions', 'aviez'], était: ['étions', 'étiez'], étaient: ['étions', 'étiez'], va: ['allons', 'allez'], vont: ['allons', 'allez'], fait: ['faisons', 'faites'], font: ['faisons', 'faites'] };
    if ((who === 'moi' || who === 'toi') && forms) push(k, k, [forms[who === 'moi' ? 0 : 1]], 'QUI_PERSONNE', `Le verbe s’accorde avec « ${who} » : « {r} ».`);
    else if ((who === 'nous' || who === 'vous') && plural[v.low(k)]) push(k, k, [plural[v.low(k)]![who === 'nous' ? 0 : 1]], 'QUI_PERSONNE', `Le verbe s’accorde avec « ${who} » : « {r} ».`);
  }
  // « Nous somme prêts »
  if (l === 'nous' && at(1) === 'somme' && !['il', 'elle', 'on', 'qui'].includes(v.low(i - 1)) && !['de', "d'"].includes(at(2)) && v.glued(i)) push(i + 1, i + 1, ['sommes'], 'NOUS_SOMMES', 'Avec « nous » : « {r} ».');
  // « Vous avait raison », « Vous manger trop »
  if (l === 'vous' && (v.opens(i) || ['si', 'quand', 'lorsque', 'mais', 'car'].includes(v.low(i - 1))) && v.plain(i + 1) && v.glued(i)) {
    const w = at(1);
    const an = v.of(i + 1);
    const known: Record<string, string[]> = { avait: ['avez', 'aviez'], avais: ['avez', 'aviez'], était: ['étiez', 'êtes'], étais: ['étiez', 'êtes'], ête: ['êtes'], été: ['étiez', 'êtes'] };
    if (known[w]) push(i + 1, i + 1, known[w]!, 'VOUS_VERBE', 'Avec « vous » : « {r} ».');
    else if (/(?:er|é)$/u.test(w) && pure(an.filter((a) => !a.inverted), (a) => infinitive(a) || pastParticiple(a)) && v.analyses(w.replace(/(?:er|é)$/u, 'ez')).length) push(i + 1, i + 1, [w.replace(/(?:er|é)$/u, 'ez')], 'VOUS_VERBE', 'Avec « vous » : « {r} ».');
  }
  // « C'est amis sont gentils »
  if (l === "c'" && at(1) === 'est' && pure(v.of(i + 2), (a) => (isNoun(a) || a.pos === 'adjective') && a.number === 'p') && v.of(i + 3).some((a) => finite(a) && a.person === 3 && a.number === 'p')) push(i, i + 1, ['ces'], 'CEST_CES', 'Devant un nom au pluriel : « {r} ».');
  // « Si j'avais su, je ne serai pas venu »
  if (l === 'je' && v.tokens[i - 1]?.text === ',') {
    const [from] = v.sentence(i);
    let imperfect = false;
    if (['si', "s'"].includes(v.low(from))) for (let q = from; q < i; q++) if (v.of(q).some((a) => finite(a) && a.tense === 'imperfect') && !v.of(q).some((a) => finite(a) && a.tense === 'present')) imperfect = true;
    let k = i + 1;
    while (["n'", 'ne', 'le', 'la', 'les', "l'", 'lui', 'leur', 'y', 'en', 'te', "t'", 'vous', 'me', "m'"].includes(v.low(k)) && k < i + 4) k++;
    if (imperfect && /rai$/u.test(v.low(k)) && v.of(k).some((a) => finite(a) && a.tense === 'future')) push(k, k, [`${v.low(k)}s`], 'SI_CONDITIONNEL', 'Après « si » et l’imparfait, le conditionnel : « {r} ».');
  }
  // « je voudrai vous poser une question », « j'aimerai savoir »
  if (['voudrai', 'aimerai', 'souhaiterai', 'désirerai'].includes(l) && ['je', "j'"].includes(v.low(i - 1)) && !['quand', 'lorsque', 'si'].includes(v.low(i - 2)) && (pure(v.of(i + 1), infinitive) || ['que', "qu'"].includes(at(1)) || (/^(?:vous|te|t'|me|m'|le|la|les|l'|y|en|lui|leur|bien)$/u.test(at(1)) && pure(v.of(i + 2), infinitive)))) push(i, i, [`${l}s`], 'POLITESSE', 'Pour une demande polie, le conditionnel : « {r} ».');
  // « La plupart des élèves est venue »
  if (l === 'plupart' && v.low(i - 1) === 'la' && at(1) === 'des') {
    let k = i + 3;
    if (v.of(k).length && v.of(k).every((a) => a.pos === 'adjective' && a.number === 'p')) k++;
    const an = v.of(k);
    if (v.of(i + 2).some((a) => isNoun(a) && a.number === 'p') && v.plain(k) && v.glued(k - 1) && (['est', 'a', 'était', 'avait', 'sera'].includes(v.low(k)) || pure(an, (a) => (finite(a) || imperative(a)) && a.number !== 'p'))) push(k, k, [otherNumber(v, v.tokens[k]!.text, 'p')], 'LA_PLUPART', 'Après « la plupart des… », le pluriel : « {r} ».');
  }
  // « Les français aiment »
  if (l === 'les' && NATIONS.has(v.tokens[i + 1]?.text ?? '') && !v.of(i - 1).some((a) => a.pos === 'adverb') && v.of(i + 2).some((a) => finite(a) && a.person === 3 && a.number === 'p') && !v.of(i + 2).some((a) => isNoun(a) || a.pos === 'adjective')) push(i + 1, i + 1, [v.tokens[i + 1]!.text.replace(/^./u, (c) => c.toUpperCase())], 'PEUPLE_MAJUSCULE', 'Un nom de peuple prend une majuscule : « {r} ».');
  // « Ils les a manger », « il l'a manger »
  if (AVOIR.has(l) && ["l'", 'les', 'nous', 'vous', "m'", "t'"].includes(v.low(i - 1)) && PERSONS.has(v.low(i - 2)) && /er$/u.test(at(1)) && v.plain(i + 1) && v.of(i + 1).some(infinitive) && !['à', 'laisser', 'faire'].includes(at(2))) {
    const p = participleOf(v, at(1));
    if (p) push(i + 1, i + 1, v.low(i - 1) === 'les' ? [`${p}s`, `${p}es`] : [p, `${p}e`], 'AVOIR_INFINITIF', 'Après « avoir », le participe passé : « {r} ».');
  }
}

function agreements(ctx: RuleContext, v: View, i: number, l: string, push: Push): void {
  const at = (n: number): string => v.low(i + n);
  const pluralNoun = (k: number): boolean => v.plain(k) && v.of(k).some((a) => isNoun(a) && a.number !== 's') && !v.of(k).some((a) => a.pos === 'numeral' || a.pos === 'preposition' || a.pos === 'conjunction');
  // vingt, cent, mille
  if (l === 'quatre-vingt' && pluralNoun(i + 1) && !['page', 'année', 'article', 'numéro'].includes(v.low(i - 1))) push(i, i, ['quatre-vingts'], 'NOMBRE_ECRIT', '« Vingt » multiplié et sans autre nombre après : « {r} ».');
  if (l === 'cent' && /^(?:deux|trois|quatre|cinq|six|sept|huit|neuf)$/u.test(v.low(i - 1)) && pluralNoun(i + 1) && !['page', 'année', 'article'].includes(v.low(i - 2))) push(i, i, ['cents'], 'NOMBRE_ECRIT', '« Cent » multiplié et sans autre nombre après : « {r} ».');
  if (l === 'cents' && /^(?:deux|trois|quatre|cinq|six|sept|huit|neuf)$/u.test(v.low(i - 1)) && /^(?:mille|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|quinze|vingt|trente|quarante|cinquante|soixante)$/u.test(at(1))) push(i, i, ['cent'], 'NOMBRE_ECRIT', '« Cent » suivi d’un autre nombre est invariable : « {r} ».');
  if (l === 'milles' && pluralNoun(i + 1) && !/^(?:marins|nautiques)$/u.test(at(1))) push(i, i, ['mille'], 'NOMBRE_ECRIT', '« Mille » est invariable : « {r} ».');
  // demi
  const half = /^demies?-(\p{L}+)$/u.exec(l);
  if (half) push(i, i, [`demi-${half[1]}`], 'DEMI', 'Devant le nom, « demi » est invariable : « {r} ».');
  if (l === 'demi' && v.low(i - 1) === 'et' && /^(?:heures?|années?|journées?|semaines?|tonnes?|douzaines?|minutes?|lieues?|livres?)$/u.test(v.low(i - 2))) push(i, i, ['demie'], 'DEMI', 'Après un nom féminin : « et {r} ».');
  if (l === 'demie' && v.low(i - 1) === 'et' && /^(?:jours?|ans?|mois|kilos?|siècles?|litres?|mètres?|kilomètres?)$/u.test(v.low(i - 2))) push(i, i, ['demi'], 'DEMI', 'Après un nom masculin : « et {r} ».');
  // « le plus de fruits possibles »
  if (l === 'possibles' && ends(v, i + 1)) {
    const [from] = v.sentence(i);
    for (let q = i - 1; q > Math.max(from, i - 5); q--) if (['plus', 'moins'].includes(v.low(q)) && v.low(q - 1) === 'le') return push(i, i, ['possible'], 'POSSIBLE', '« Le plus … {r} » : invariable, « qu’il est possible ».', false);
  }
  // « des robes marrons », « des chemises bleues claires »
  if (['marrons', 'oranges'].includes(l) && v.plain(i - 1) && v.glued(i - 1) && v.of(i - 1).some((a) => isNoun(a) && a.number === 'p') && !/^(?:de|d'|des|les)$/u.test(v.low(i - 1))) push(i, i, [l.slice(0, -1)], 'COULEUR', 'Un nom employé comme couleur est invariable : « {r} ».');
  const colour = /^(bleu|vert|gris|brun|jaune|rouge|rose|violet)(?:e|s|es|te|tes)$/u.exec(l);
  const shade = /^(clair|foncé|pâle|vif|vive|marine|ciel)(?:e|s|es)?$/u.exec(at(1));
  if (colour && shade && !['et', 'ou'].includes(at(2)) && v.glued(i) && v.of(i - 1).some(isNoun) && (l !== colour[1] || at(1) !== shade[1])) push(i, i + 1, [`${colour[1]} ${shade[1] === 'vive' ? 'vif' : shade[1]}`], 'COULEUR', 'Une couleur nuancée est invariable : « {r} ».', false);
  // « trop fatiguant », « le jour précédant. »
  const verbal = VERBAL_ADJECTIVE[l];
  if (verbal && [1, 2].some((n) => ETRE.has(v.low(i - n)) || /^(?:très|trop|si|plus|moins|assez|aussi)$/u.test(v.low(i - n)) && n === 1) && !['en'].includes(v.low(i - 1)) && (ends(v, i + 1) || v.of(i + 1).some((a) => ['preposition', 'conjunction', 'adverb'].includes(a.pos ?? '')))) {
    const plural = [1, 2].some((n) => ETRE_PLURAL.has(v.low(i - n)));
    push(i, i, plural ? [`${verbal}s`, `${verbal}es`] : [verbal, `${verbal}e`], 'ADJECTIF_VERBAL', 'L’adjectif s’écrit « {r} ».');
  }
  if (l === 'précédant' && v.of(i - 1).some((a) => isNoun(a) && a.gender === 'm' && a.number === 's') && ends(v, i + 1)) push(i, i, ['précédent'], 'ADJECTIF_VERBAL', 'L’adjectif s’écrit « {r} ».');
  // « zéro fautes »
  if (l === 'zéro' && v.plain(i + 1) && v.glued(i) && v.of(i + 1).some(isNoun) && v.of(i + 1).every((a) => a.number === 'p' || finite(a))) push(i + 1, i + 1, [inflect(v, v.tokens[i + 1]!.text, isNoun, v.of(i + 1).find(isNoun)!.gender === 'f' ? 'f' : 'm', 's')], 'ZERO', 'Après « zéro », le singulier : « {r} ».', false);
  // « des portes-manteaux »
  const compound = /^(porte|tire|ouvre|casse|essuie|couvre|coupe|lance|brise|gratte|presse|sèche|lave|cache|garde-manger)s-(\p{L}{3,})$/u.exec(l);
  if (compound && !/^(?:fenêtres?|tambours?|cochères?|folles?|jarretelles?)$/u.test(compound[2]!) && !['cache', 'coupe', 'presse'].includes(compound[1]!)) push(i, i, [`${compound[1]}-${compound[2]}`], 'COMPOSE', 'Dans ce mot composé, le verbe est invariable : « {r} ».');
  // « beaucoup de personne »
  if (['beaucoup', 'trop', 'tant', 'combien', 'plein', 'tellement', 'énormément', 'autant'].includes(l) && ['de', "d'"].includes(at(1)) && COUNTABLE.has(v.tokens[i + 2]?.text ?? '') && !v.of(i + 3).some((a) => a.pos === 'adjective' && a.number === 's')) push(i + 2, i + 2, [`${v.tokens[i + 2]!.text}s`], 'BEAUCOUP_DE', `Après « ${v.tokens[i]!.text} de », ce qui se compte est au pluriel : « {r} ».`);
  // « vous êtes tous invité », « ils sont tous les deux tombé »
  if ((l === 'tous' || l === 'toutes') && ETRE_PLURAL.has(v.low(i - 1))) {
    let k = at(1) === 'les' && /^(?:deux|trois|quatre)$/u.test(at(2)) ? i + 3 : i + 1;
    while (v.adverb(k)) k++;
    const an = v.of(k).filter((a) => !a.inverted);
    if (v.plain(k) && v.glued(k - 1) && an.some(pastParticiple) && pure(an, (a) => (pastParticiple(a) || a.pos === 'adjective' || isNoun(a)) && a.number === 's')) push(k, k, [inflect(v, v.tokens[k]!.text, (a) => pastParticiple(a) || a.pos === 'adjective', l === 'tous' ? 'm' : 'f', 'p')], 'TOUS_ACCORD', `Accord avec « ${v.tokens[i]!.text} » : « {r} ».`);
  }
  void ctx;
}

function participles(v: View, i: number, l: string, push: Push): void {
  const token = v.tokens[i] as Token;
  if (!v.plain(i)) return;
  const an = v.of(i).filter((a) => !a.inverted);
  if (!an.some(pastParticiple)) return;
  const forms = an.filter(pastParticiple);
  const base = forms.some((a) => a.gender === 'm' && a.number !== 'p') ? token.text : inflect(v, token.text, pastParticiple, 'm', 's');
  // « elles se sont parlées »
  if (base && base !== token.text && ['parlé', 'téléphoné', 'succédé', 'menti', 'souri', 'ressemblé', 'nui', 'plu'].includes(base)) {
    for (let n = 1; n <= 3; n++) {
      if (ETRE.has(v.low(i - n)) && ['se', "s'", 'nous', 'vous'].includes(v.low(i - n - 1)) && base !== 'plu') return push(i, i, [base], 'PRONOMINAL', 'On parle « à » quelqu’un : participe invariable, « {r} ».');
      if (AVOIR.has(v.low(i - n)) && base === 'parlé' && back(v, i, 7, words('dont'))) return push(i, i, [base], 'PRONOMINAL', 'Avec « avoir » et « dont », le participe est invariable : « {r} ».');
      if (!v.adverb(i - n)) break;
    }
  }
  // « elle s'est lavée les mains »
  if (base && base !== token.text && forms.some((a) => SELF_COD.has(a.lemma)) && !['que', "qu'"].includes(v.low(i - 3)) && ETRE.has(v.low(i - 1)) && ['se', "s'", 'me', "m'", 'te', "t'"].includes(v.low(i - 2)) && ['les', 'le', 'la', "l'", 'un', 'une', 'des'].includes(v.low(i + 1)) && v.of(i + 2).some(isNoun) && !/^(?:jour|matin|soir|nuit|lendemain|semaine|première|premier|fois|veille)$/u.test(v.low(i + 2))) push(i, i, [base], 'PRONOMINAL', 'Le complément suit le verbe : participe invariable, « {r} ».');
  // « j'en ai mangées trois »
  if (base && base !== token.text && AVOIR.has(v.low(i - 1)) && v.low(i - 2) === 'en' && PERSONS.has(v.low(i - 3)) && !back(v, i, 10, words("que qu' comme"))) push(i, i, [base], 'EN_PARTICIPE', 'Avec « en », le participe est invariable : « {r} ».', false);
  // « les fleurs que j'ai acheté »
  relative(v, i, push);
}

/** Accord avec le complément placé avant : « les fleurs que j'ai achetées ». */
function relative(v: View, i: number, push: Push): void {
  const an = v.of(i).filter((a) => !a.inverted);
  if (!an.every((a) => pastParticiple(a) || a.pos === 'adjective' || (isNoun(a) && a.gender === 'm') || (finite(a) && a.person === 3 && /[iu]t$/u.test(v.tokens[i]!.text))) || an.filter(pastParticiple).some((a) => NO_COD.has(a.lemma) || a.gender !== 'm' || a.number !== 's')) return;
  let k = i - 1;
  while (v.adverb(k) && k > i - 3) k--;
  if (!AVOIR.has(v.low(k)) || ['eu', 'avoir', 'ayant'].includes(v.low(k))) return;
  k--;
  if (["n'", 'ne'].includes(v.low(k))) k--;
  if (!PERSONS.has(v.low(k))) return;
  k--;
  if (!['que', "qu'"].includes(v.low(k)) || !v.glued(k) || !v.glued(k - 1)) return;
  // Rien derrière qui puisse être le complément.
  const next = v.of(i + 1);
  if (v.word(i + 1) && !ETRE.has(v.low(i + 1)) && (!next.length || next.some((a) => ['determiner', 'numeral', 'pronoun'].includes(a.pos ?? '') || infinitive(a) || isNoun(a)) || ['à', 'que', "qu'", 'de', "d'", 'du', 'des'].includes(v.low(i + 1)))) return;
  if (v.tokens[i + 1]?.kind === 'number') return;
  const head = v.of(k - 1);
  const noun = head.find(isNoun);
  if (!noun || !v.plain(k - 1) || !head.every((a) => isNoun(a) || a.pos === 'adjective' || (finite(a) && !a.inverted)) || THAT_NOUNS.has(noun.lemma) || new Set(head.filter(isNoun).map((a) => `${a.gender}${a.number}`)).size > 1) return;
  if (noun.gender === 'e' || noun.number === 'i' || (noun.gender === 'm' && noun.number === 's')) return;
  let d = k - 2;
  if (v.of(d).some((a) => a.pos === 'adjective') && !v.of(d).some((a) => a.pos === 'determiner')) d--;
  if (!v.of(d).some((a) => a.pos === 'determiner') && !/^(?:deux|trois|quatre|cinq|six|dix)$/u.test(v.low(d))) return;
  // « un bouquet de fleurs que… », « l'auteur des livres que… » : l'antécédent peut être plus haut.
  if (['des', 'aux', 'de', 'du', 'au'].includes(v.low(d)) || ['de', "d'", 'des', 'à', 'aux', 'que', "qu'", 'parmi', 'comme', 'sur', 'dans', 'pour', 'par', 'avec'].includes(v.low(d - 1))) return;
  if (lemmaBack(v, d, 3, TELL_VERBS)) return;
  push(i, i, [inflect(v, v.tokens[i]!.text, pastParticiple, noun.gender as 'm' | 'f', noun.number as 's' | 'p')], 'COD_AVANT', `Le complément « ${v.tokens[k - 1]!.text} » est placé avant : « {r} ».`, false);
}
