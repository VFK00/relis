/**
 * Accords qui demandent de reconnaître le groupe nominal :
 * - GROUPE_PLURIEL : « les troupes française », « les autres société », « de nombreux talent » ;
 * - COMPTE_PLURIEL : « une centaine d'année », « un grand nombre de spectateur » ;
 * - DET_GENRE : « un incarnation », « cet bataille », « un grande nombre » ;
 * - SUJET_ATTRIBUT : « son autorité est limité », « toutes les scènes ont été tournée » ;
 * - SUJET_VERBE : « les Français dispose », « le Bruant des roseaux comptent ».
 *
 * Prudence : le groupe sujet doit ouvrir la proposition (sinon son nom peut être le complément d'un
 * autre : « la fille du voisin est partie »), et toute lecture correcte du mot fait taire la règle.
 */
import type { Analysis, Lexicon } from '../lexicon/lexicon.ts';
import type { Token } from '../text/tokenize.ts';
import { t, type RuleContext, type RuleHit } from './types.ts';
import { formHits } from './fr-verbes.ts';
import { adjectival, finite, hasGender, hasNumber, imperative, inflect, infinitive, isVerb, participleOf, pastParticiple, viewOf, type Gender, type Num, type View } from './fr-view.ts';

interface Determiner {
  gender?: Gender;
  number: Num;
}
const DETERMINERS: Record<string, Determiner | undefined> = {
  le: { gender: 'm', number: 's' }, la: { gender: 'f', number: 's' }, "l'": { number: 's' }, un: { gender: 'm', number: 's' }, une: { gender: 'f', number: 's' },
  ce: { gender: 'm', number: 's' }, cet: { gender: 'm', number: 's' }, cette: { gender: 'f', number: 's' }, mon: { number: 's' }, ton: { number: 's' }, son: { number: 's' },
  ma: { gender: 'f', number: 's' }, ta: { gender: 'f', number: 's' }, sa: { gender: 'f', number: 's' }, notre: { number: 's' }, votre: { number: 's' }, leur: { number: 's' }, chaque: { number: 's' },
  aucun: { gender: 'm', number: 's' }, aucune: { gender: 'f', number: 's' },
  les: { number: 'p' }, des: { number: 'p' }, ces: { number: 'p' }, mes: { number: 'p' }, tes: { number: 'p' }, ses: { number: 'p' }, nos: { number: 'p' }, vos: { number: 'p' }, leurs: { number: 'p' },
  plusieurs: { number: 'p' }, quelques: { number: 'p' }, certains: { gender: 'm', number: 'p' }, certaines: { gender: 'f', number: 'p' }, aux: { number: 'p' },
};
/** « je la regarde », « il les montre » : pronom, pas déterminant. */
const BEFORE_PRONOUN = new Set(['je', "j'", 'tu', 'il', 'elle', 'on', 'nous', 'vous', 'ils', 'elles', 'ne', "n'", 'me', "m'", 'te', "t'", 'se', "s'", 'qui', 'ça', 'cela', 'en', 'y']);
/** Adjectifs placés couramment avant le nom (lemmes). */
const PRENOMINAL = new Set([
  'grand', 'petit', 'bon', 'mauvais', 'beau', 'nouveau', 'vieux', 'jeune', 'gros', 'haut', 'long', 'premier', 'second', 'deuxième', 'troisième', 'dernier', 'prochain', 'autre', 'même', 'seul', 'véritable', 'vrai', 'faux',
  'simple', 'important', 'large', 'meilleur', 'ancien', 'double', 'fort', 'immense', 'énorme', 'vaste', 'formidable', 'particulier', 'nombreux', 'court', 'bref', 'célèbre', 'principal', 'moindre', 'certain', 'différent', 'divers',
  'rare', 'multiple', 'futur', 'présent', 'actuel', 'excellent', 'magnifique', 'brillant', 'profond', 'léger', 'lourd', 'puissant', 'riche', 'triste', 'joli', 'gentil', 'pauvre', 'sérieux', 'réel', 'éventuel', 'récent', 'forte',
]);
/** Noms de quantité : l'accord se fait souvent avec le complément (« une majorité de Français pensent »). */
const COLLECTIVE = new Set([
  'majorité', 'minorité', 'plupart', 'partie', 'moitié', 'tiers', 'quart', 'nombre', 'ensemble', 'série', 'groupe', 'foule', 'dizaine', 'douzaine', 'quinzaine', 'vingtaine', 'trentaine', 'quarantaine', 'cinquantaine', 'soixantaine',
  'centaine', 'millier', 'million', 'milliard', 'reste', 'restant', 'totalité', 'type', 'sorte', 'espèce', 'genre', 'multitude', 'quantité', 'poignée', 'couple', 'paire', 'suite', 'infinité', 'masse', 'tas', 'équipe', 'bande', 'troupe',
  'collection', 'liste', 'variété', 'dose', 'proportion', 'pourcentage', 'part', 'peu', 'trentième', 'cinquième', 'dixième', 'mélange', 'un', 'une', 'succession', 'pléthore', 'kyrielle', 'myriade', 'flot', 'armée', 'gens', 'personne', 'chose', 'air', 'mode', 'façon',
]);
const COMPLEMENT_HEADS = new Set(['de', "d'", 'du', 'des', 'à', 'au', 'aux', 'en', 'sur', 'dans', 'pour', 'par', 'entre', 'avec', 'sans', 'chez', 'sous', 'contre']);
/** Mots après lesquels commence une proposition : le groupe qui suit en est le sujet. */
const CLAUSE_OPENERS = new Set(['que', "qu'", 'lorsque', "lorsqu'", 'quand', 'si', 'puisque', "puisqu'", 'car', 'mais', 'donc', 'où', 'dont', 'cependant', 'or', 'ensuite', 'enfin', 'toutefois', 'quoique']);
/** « d'autres raisons que la défense », « ainsi que le développement » : « que » ne commence pas de proposition. */
const COMPARISON = new Set(['autre', 'autres', 'même', 'mêmes', 'plus', 'moins', 'mieux', 'pire', 'meilleur', 'meilleure', 'meilleurs', 'meilleures', 'tel', 'telle', 'tels', 'telles', 'aussi', 'ainsi', 'tant', 'autant', 'davantage', 'plutôt', 'ne', "n'", 'comme', 'sinon', 'si']);
/** Métiers et titres : « la professeur », « une auteur » sont des usages, pas des fautes. */
const EPICENE_USE = new Set(['auteur', 'écrivain', 'poète', 'docteur', 'professeur', 'prof', 'chef', 'ministre', 'maire', 'médecin', 'ingénieur', 'juge', 'témoin', 'député', 'metteur', 'compositeur', 'sculpteur', 'peintre', 'amateur', 'assesseur', 'censeur', 'consul', 'successeur', 'prédécesseur', 'procureur', 'gouverneur', 'vainqueur', 'chirurgien', 'écuyer', 'mannequin', 'soldat', 'officier', 'marin', 'pilote', 'guide', 'garde', 'maître', 'avocat', 'général', 'colonel', 'lieutenant', 'capitaine', 'sergent', 'préfet', 'recteur', 'rapporteur', 'réalisateur', 'producteur', 'défenseur', 'entraîneur', 'leader', 'manager', 'designer', 'coach', 'otage', 'clown', 'tyran', 'imposteur', 'agresseur', 'bébé', 'ex']);
/** Genre flottant ou emploi particulier : on se tait. */
const GENDER_UNSURE = new Set(['chlordécone', 'wicca', 'mi', 'cent', 'mille', 'pseudo', 'ex', 'après-midi', 'covid', 'interview', 'enzyme', 'perce-neige', 'météorite', 'oasis', 'alvéole', 'réglisse', 'gent', 'amour', 'orgue', 'délice', 'hymne', 'œuvre', 'personne', 'gens', 'chose', 'foudre', 'aigle', 'couple', 'merci', 'relâche', 'palabre', 'entrecôte', 'avant-guerre', 'après-guerre', 'autoroute', 'web', 'job', 'steppe', 'polaire', 'fac', 'diesel', 'minuit', 'midi', 'espèce', 'fut', 'type', 'super', 'extra', 'ultra', 'vidéo', 'radio', 'auto', 'photo', 'moto', 'vélo', 'mini', 'maxi', 'demi', 'game', 'team', 'city', 'line', 'box', 'party']);
const TIME_NOUNS = new Set(['seconde', 'minute', 'heure', 'jour', 'journée', 'nuit', 'soir', 'matin', 'semaine', 'mois', 'an', 'année', 'instant', 'moment', 'temps', 'fois', 'cas', 'siècle', 'décennie', 'mètre', 'kilomètre', 'centimètre', 'pas', 'saison', 'trimestre', 'semestre']);
const ETRE: Record<string, Num | undefined> = {
  est: 's', était: 's', fut: 's', sera: 's', serait: 's', soit: 's', 'fût': 's', sont: 'p', étaient: 'p', furent: 'p', seront: 'p', seraient: 'p', soient: 'p', fussent: 'p',
};
const AVOIR: Record<string, Num | undefined> = {
  a: 's', avait: 's', aura: 's', aurait: 's', ait: 's', eut: 's', 'eût': 's', ont: 'p', avaient: 'p', auront: 'p', auraient: 'p', aient: 'p', eurent: 'p',
};
/** « restent contrastées », « semble acquise » : l'attribut suit directement. */
const STATE_VERBS = new Set(['rester', 'demeurer', 'devenir', 'redevenir', 'sembler', 'paraître']);
/** « méritent d'être distinguées », « vient d'être créée ». */
const DE_ETRE = new Set(['mériter', 'venir', 'cesser', 'continuer', 'risquer', 'éviter', 'refuser', 'accepter', 'finir', 'menacer']);
const MODAL_ETRE = new Set(['pouvoir', 'devoir', 'sembler', 'paraître', 'aller']);
/** « elles sont fait pour », « ci-joint », « y compris » : invariables ou trop ambigus. */
const NEVER_ATTRIBUTE = new Set(['autres', 'chic', 'littoral', 'fait', 'dit', 'tel', 'tout', 'tous', 'toute', 'toutes', 'fort', 'haut', 'court', 'bas', 'juste', 'plein', 'seul', 'même', 'compris', 'vu', 'excepté', 'passé', 'soi-disant', 'ok', 'super', 'standard', 'demi', 'certain', 'autre', 'sensé', 'censé', 'quelque', 'tant', 'gratis', 'net', 'droit', 'sympa', 'clair', 'nul', 'or', 'bel', 'neuf', 'parlant']);
const COLOURS = new Set(['bleu', 'rouge', 'vert', 'jaune', 'noir', 'blanc', 'gris', 'brun', 'rose', 'violet', 'beige', 'mauve', 'marron', 'orange', 'roux', 'blond', 'châtain', 'pourpre', 'vermillon', 'turquoise', 'kaki', 'crème', 'ivoire', 'doré', 'argenté']);
const INVARIABLE_USE = new Set(['lavallière', 'haut', 'bas', 'court', 'fort', 'grand', 'ferme', 'net', 'droit', 'cher', 'dur', 'clair', 'bon', 'moyen', 'plein', 'mi', 'demi', 'semi', 'fin', 'premier', 'second', 'dernier', 'petit', 'gros', 'long', 'seul', 'tel', 'tout', 'même', 'sauf', 'maximum', 'minimum', 'standard', 'express', 'nature', 'compris', 'passé', 'excepté', 'vu', 'inclus', 'joint', 'public', 'type', 'clé', 'record', 'pilote', 'phare', 'maison', 'surprise', 'littoral', 'chic', 'mode', 'pop', 'rock', 'snob', 'antichoc', 'limite', 'cible', 'libre', 'double', 'simple', 'multiple', 'unique', 'grandeur', 'sud', 'nord', 'est', 'ouest', 'mort']);
const COUNTERS = new Set(['centaine', 'dizaine', 'douzaine', 'quinzaine', 'vingtaine', 'trentaine', 'quarantaine', 'cinquantaine', 'soixantaine', 'millier', 'milliers', 'centaines', 'dizaines', 'douzaines', 'million', 'millions', 'milliard', 'milliards', 'multitude']);
const MONTHS = new Set(['vendémiaire', 'brumaire', 'frimaire', 'nivôse', 'pluviôse', 'ventôse', 'germinal', 'floréal', 'prairial', 'messidor', 'thermidor', 'fructidor', 'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']);
const NUMERALS = new Set(['deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'cent', 'cents', 'mille']);

/** Institutions et noms uniques écrits avec une majuscule, dont le genre est celui du nom commun. */
const CAPITAL_HEADS = new Set(['Cour', 'État', 'Église', 'Commission', 'Constitution', 'Assemblée', 'Sénat', 'Chambre', 'Conseil', 'Parlement', 'République', 'Empire', 'Armée', 'Bourse', 'Société', 'Université', 'Académie', 'Marine', 'Ligue', 'Fédération', 'Union', 'Banque', 'Compagnie', 'Couronne', 'Bible', 'Coupe', 'Renaissance', 'Révolution', 'Terre', 'Lune', 'Soleil', 'Gouvernement', 'Ministère', 'Direction', 'Ville', 'Région', 'Communauté', 'Fondation', 'Confédération', 'Nation', 'Résistance', 'Réforme', 'Convention']);
/** « à son tour », « tout d'un coup », « pour sa part », « au final » : l'adjectif qui suit porte sur le sujet. */
const ADVERBIAL_HEADS = new Set(['part', 'coup', 'final', 'préalable', 'tour', 'égard', 'insu', 'bref', 'besoin', 'moment', 'point', 'titre', 'fond', 'total', 'contraire', 'mesure', 'gré', 'hasard', 'âge', 'cas', 'passage', 'fait', 'occasion', 'cours', 'début', 'fin', 'départ', 'instar', 'détriment', 'demeurant', 'reste', 'surplus', 'sein', 'premier', 'second', 'dernier', 'maximum', 'minimum', 'mieux', 'plus', 'moins', 'pire', 'secours', 'retour', 'réveil', 'printemps', 'hiver', 'automne', 'été', 'instant', 'propre', 'juste', 'large', 'vu', 'sus', 'dedans', 'dehors', 'exception', 'œil', 'tête', 'pied', 'main', 'cœur']);

export interface NounGroup {
  /** Indice du déterminant, du nom principal, et du dernier mot du groupe. */
  det: number;
  head: number;
  end: number;
  /** Absent : genre inconnu (nom épicène, déterminant neutre). */
  gender?: Gender;
  number: Num;
}

/** Déterminant à l'indice `i`, nombres compris (« 143 personnes », « deux approches »). */
export function determinerAt(v: View, i: number): Determiner | undefined {
  const token = v.tokens[i];
  if (!token) return undefined;
  const l = v.low(i);
  if (DETERMINERS[l]) return DETERMINERS[l];
  if (NUMERALS.has(l) && l !== 'cent') return { number: 'p' };
  if (token.kind === 'number' && /^\d{1,3}(?:[ \u00a0\u202f.]?\d{3})*$/u.test(token.text) && Number(token.text.replace(/\D/gu, '')) >= 2 && v.tokens[i - 1]?.kind !== 'number') return { number: 'p' };
  return undefined;
}

/** Noms de peuples au pluriel, reconnus à leur suffixe. */
const PEOPLE = /^\p{Lu}\p{Ll}{2,}(?:ais|ois|ains|iens|éens|ands|gnols|tons|xons|ecs|urcs|usses|isses|elges|arabes|ites)$/u;
const NOT_NOMINAL = new Set(['preposition', 'conjunction', 'pronoun', 'determiner', 'adverb']);

/** Groupe nominal bien formé qui commence au déterminant `i`, ou rien. */
export function nounGroup(v: View, i: number): NounGroup | undefined {
  const det = determinerAt(v, i);
  if (!det || !v.glued(i)) return undefined;
  const d = v.low(i);
  if (['le', 'la', "l'", 'les', 'leur'].includes(d) && BEFORE_PRONOUN.has(v.low(i - 1))) return undefined;
  let j = i + 1;
  if (det.number === 'p') while (j < i + 3 && (v.tokens[j]?.kind === 'number' || NUMERALS.has(v.low(j))) && v.glued(j)) j++;
  let prenominal = 0;
  while (prenominal < 2 && v.plain(j) && v.glued(j) && v.of(j).some((a) => a.pos === 'adjective' && PRENOMINAL.has(a.lemma)) && v.plain(j + 1) && v.of(j + 1).some((a) => a.pos === 'noun') && !v.of(j + 1).every((a) => a.pos !== 'noun' || a.lemma === v.of(j)[0]?.lemma)) {
    if (!v.of(j).some((a) => adjectival(a) && hasNumber(a, det.number))) return undefined;
    j++;
    prenominal++;
  }
  // « les Français », « les Teutons » : un peuple. Les titres et les marques (« Les Échos ») restent dehors.
  if (det.number === 'p' && PEOPLE.test(v.word(j)?.text ?? '') && v.tokens[j]!.text === v.word(j)!.text && !/^\p{Lu}/u.test(v.word(j + 1)?.text ?? '')) return { det: i, head: j, end: j, number: 'p' };
  if (!v.plain(j) && !(CAPITAL_HEADS.has(v.word(j)?.text ?? '') && det.number === 's')) return undefined;
  const all = v.of(j);
  if (all.some((a) => a.pos === 'proper-noun')) return undefined;
  if (det.number === 'p' && ['personnes', 'gens'].includes(v.low(j))) return { det: i, head: j, end: j, gender: v.low(j) === 'gens' ? 'm' : 'f', number: 'p' };
  // Nom inconnu du lexique, mais au pluriel : « les atriaux sont… ». Le genre reste inconnu.
  if (!all.length && det.number === 'p' && /[sx]$/u.test(v.word(j)!.text)) return { det: i, head: j, end: j, ...(det.gender ? { gender: det.gender } : {}), number: 'p' };
  const nouns = all.filter((a) => a.pos === 'noun' && hasNumber(a, det.number));
  if (!nouns.length || all.some((a) => NOT_NOMINAL.has(a.pos ?? ''))) return undefined;
  // « le malade », « la seule » : adjectif substantivé, le genre vient du déterminant.
  const genders = new Set(nouns.map((a) => a.gender));
  let gender: Gender | undefined;
  if (det.gender) {
    if (![...genders].some((g) => !g || g === 'e' || g === det.gender)) return undefined;
    gender = det.gender;
  } else if (genders.size === 1 && (genders.has('m') || genders.has('f'))) gender = [...genders][0] as Gender;
  // « son amie », « mon école » : possessif masculin devant voyelle, le nom seul décide.
  let end = j;
  let post = 0;
  while (post < 2 && v.glued(end) && v.plain(end + 1)) {
    const an = v.of(end + 1);
    if (!an.length || an.some((a) => (finite(a) && !a.inverted) || NOT_NOMINAL.has(a.pos ?? '')) || !an.some((a) => adjectival(a) && hasNumber(a, det.number) && (!gender || hasGender(a, gender)))) break;
    end++;
    post++;
  }
  return { det: i, head: j, end, ...(gender ? { gender } : {}), number: det.number };
}

/** Avance après les compléments du nom (« des récoltes du village de Gex »), sans franchir un verbe. */
function skipComplements(v: View, from: number): number {
  let k = from;
  if (!COMPLEMENT_HEADS.has(v.low(k))) return from;
  while (k < from + 10) {
    const w = v.word(k);
    if (!w) return k;
    const l = v.low(k);
    if (COMPLEMENT_HEADS.has(l) || DETERMINERS[l]) {
      k++;
      continue;
    }
    if (/^\p{Lu}/u.test(w.text)) {
      k++;
      continue;
    }
    if (ETRE[l] || AVOIR[l]) return k;
    const an = v.of(k);
    if (!an.length || !an.some((a) => a.pos === 'noun' || adjectival(a))) return k;
    if (an.some((a) => finite(a)) && !an.some((a) => a.pos === 'noun')) return k;
    k++;
  }
  return -1;
}

const clauseStart = (v: View, i: number): boolean => {
  if (v.opens(i)) return true;
  const prev = v.tokens[i - 1];
  if (!prev) return true;
  if (prev.kind === 'word') {
    const p = v.low(i - 1);
    if (!CLAUSE_OPENERS.has(p)) return false;
    return !((p === 'que' || p === "qu'") && [2, 3, 4].some((k) => COMPARISON.has(v.low(i - k))));
  }
  return prev.kind === 'punct' && /^[;:(«"“•*–—]$/u.test(prev.text);
};

/** Après une virgule : proposition nouvelle seulement si ce qui précède n'est pas un autre groupe (énumération). */
const afterIntroduction = (v: View, i: number): boolean => {
  if (v.tokens[i - 1]?.text !== ',') return false;
  const [from] = v.sentence(i);
  const first = v.low(from);
  return i - from <= 12 && (COMPLEMENT_HEADS.has(first) || CLAUSE_OPENERS.has(first) || ['après', 'avant', 'pendant', 'durant', 'depuis', 'dès', 'selon', 'malgré', 'grâce', 'lors', 'finalement', 'aujourd\'hui', 'actuellement', 'parfois', 'souvent'].includes(first));
};

/** Lit « est », « a été », « peut être », « semble » à partir de `k` : nombre du verbe et mot suivant. */
function copula(v: View, k: number): { number: Num; next: number; afterEtre: boolean } | undefined {
  let j = k;
  if (["n'", 'ne'].includes(v.low(j))) j++;
  if (['y', 'en', 'lui', 'leur'].includes(v.low(j))) j++;
  const l = v.low(j);
  const skip = (from: number): number => {
    let q = from;
    while (q < from + 4 && v.word(q) && v.adverb(q) && !['tout'].includes(v.low(q))) q++;
    return q;
  };
  if (ETRE[l]) return { number: ETRE[l]!, next: skip(j + 1), afterEtre: true };
  if (AVOIR[l]) {
    const q = skip(j + 1);
    return v.low(q) === 'été' ? { number: AVOIR[l]!, next: skip(q + 1), afterEtre: true } : undefined;
  }
  const modal = v.of(j).find((a) => finite(a) && MODAL_ETRE.has(a.lemma) && a.person === 3);
  if (modal?.number && !v.of(j).some((a) => a.pos === 'noun')) {
    const q = skip(j + 1);
    if (v.low(q) === 'être') return { number: modal.number as Num, next: skip(q + 1), afterEtre: true };
    if (v.low(q) === 'avoir' && v.low(q + 1) === 'été') return { number: modal.number as Num, next: skip(q + 2), afterEtre: true };
  }
  const other = v.of(j).find((a) => finite(a) && a.person === 3 && a.mood === 'indicative' && (STATE_VERBS.has(a.lemma) || DE_ETRE.has(a.lemma)));
  if (other?.number && !v.of(j).some((a) => a.pos === 'noun' && a.lemma !== 'reste')) {
    const q = skip(j + 1);
    if (DE_ETRE.has(other.lemma)) return v.low(q) === "d'" && v.low(q + 1) === 'être' ? { number: other.number as Num, next: skip(q + 2), afterEtre: true } : undefined;
    if (v.low(q) !== 'être' && v.of(q).some(adjectival)) return { number: other.number as Num, next: q, afterEtre: false };
  }
  return undefined;
}

const SUBJECT_PRONOUNS: Record<string, { gender: Gender; number: Num } | undefined> = {
  il: { gender: 'm', number: 's' }, elle: { gender: 'f', number: 's' }, ils: { gender: 'm', number: 'p' }, elles: { gender: 'f', number: 'p' },
};

/** 3e personne du singulier ↔ du pluriel, même verbe, même temps. */
const TO_PLURAL: Array<[RegExp, string]> = [
  [/e$/u, 'ent'], [/ait$/u, 'aient'], [/a$/u, 'èrent'], [/a$/u, 'ont'], [/it$/u, 'issent'], [/it$/u, 'irent'], [/it$/u, 'isent'], [/it$/u, 'ivent'], [/it$/u, 'ient'], [/ut$/u, 'urent'], [/t$/u, 'tent'], [/$/u, 'ent'], [/ient$/u, 'iennent'], [/end$/u, 'ennent'],
  [/int$/u, 'inrent'], [/oit$/u, 'oivent'], [/oit$/u, 'oient'], [/aît$/u, 'aissent'], [/ait$/u, 'aissent'], [/eut$/u, 'euvent'], [/eut$/u, 'eulent'], [/ut$/u, 'uent'], [/t$/u, 'ent'], [/int$/u, 'ignent'], [/rt$/u, 'rent'],
];
const TO_SINGULAR: Array<[RegExp, string]> = [
  [/ent$/u, 'e'], [/aient$/u, 'ait'], [/èrent$/u, 'a'], [/ont$/u, 'a'], [/issent$/u, 'it'], [/irent$/u, 'it'], [/isent$/u, 'it'], [/ivent$/u, 'it'], [/ient$/u, 'it'], [/urent$/u, 'ut'], [/tent$/u, 't'], [/ent$/u, ''], [/iennent$/u, 'ient'], [/ennent$/u, 'end'],
  [/inrent$/u, 'int'], [/oivent$/u, 'oit'], [/oient$/u, 'oit'], [/aissent$/u, 'aît'], [/euvent$/u, 'eut'], [/eulent$/u, 'eut'], [/ent$/u, 't'],
];
const IRREGULAR_PLURAL: Record<string, string> = { a: 'ont', est: 'sont', va: 'vont', fait: 'font', dit: 'disent', sait: 'savent', meurt: 'meurent', écrit: 'écrivent', vit: 'vivent', suit: 'suivent', sert: 'servent', dort: 'dorment', perd: 'perdent' };

export function otherNumber(v: View, form: string, number: Num): string | undefined {
  const all = v.analyses(form).filter((a) => finite(a) && a.person === 3 && !hasNumber(a, number));
  const own = all.some((a) => a.mood === 'indicative') ? all.filter((a) => a.mood === 'indicative') : all;
  if (!own.length) return undefined;
  const tries = number === 'p' ? [IRREGULAR_PLURAL[form], ...TO_PLURAL.map(([re, to]) => (re.test(form) ? form.replace(re, to) : undefined))] : [Object.entries(IRREGULAR_PLURAL).find(([, p]) => p === form)?.[0], ...TO_SINGULAR.map(([re, to]) => (re.test(form) ? form.replace(re, to) : undefined))];
  return tries.find((c) => c && v.analyses(c).some((a) => finite(a) && a.person === 3 && hasNumber(a, number) && own.some((o) => o.lemma === a.lemma && o.mood === a.mood && o.tense === a.tense)));
}

export function groupAgreementHits(ctx: RuleContext, lexicon: Lexicon): RuleHit[] {
  const v = viewOf(ctx, lexicon);
  const { tokens } = v;
  const hits: RuleHit[] = [];
  const taken = new Set<number>();
  const push = (token: Token, fixes: Array<string | undefined>, subId: string, fr: string, sure = false, last: Token = token): void => {
    const replacements = [...new Set(fixes.filter((f): f is string => Boolean(f) && f !== token.text))];
    if (!replacements.length || taken.has(token.start)) return;
    taken.add(token.start);
    hits.push({
      offset: token.start, length: last.end - token.start, subId, confident: sure && replacements.length === 1, replacements,
      message: t({ fr: fr.replace('{r}', replacements[0]!), en: `Agreement: “${replacements[0]}”.` }, ctx.base),
      shortMessage: t({ fr: 'Accord', en: 'Agreement' }, ctx.base),
    });
  };
  const nounOnly = (an: Analysis[]): boolean => an.length > 0 && an.some((a) => a.pos === 'noun') && an.every((a) => a.pos === 'noun' || a.pos === 'adjective');
  /** Adjectif (ou participe) que rien d'autre qu'un nom du même mot ne concurrence. */
  const pureAdjective = (an: Analysis[]): boolean => {
    const lemmas = new Set(an.filter(adjectival).map((a) => a.lemma));
    return lemmas.size > 0 && an.filter((a) => !a.inverted).every((a) => adjectival(a) || (a.pos === 'noun' && lemmas.has(a.lemma)));
  };

  for (let i = 0; i < tokens.length; i++) {
    const d = v.low(i);

    // ------------------------------------------------------------------ genre du déterminant
    if (['un', 'une', 'cet', 'cette', 'ce', 'ma', 'ta', 'sa', 'aucun', 'aucune', 'le', 'la', 'mon', 'ton', 'son'].includes(d) && v.glued(i)) detGender(i, d);

    // ------------------------------------------------------------------ pluriel dans le groupe
    pluralGroup(i, d);
    afterNoun(i, d);

    // ------------------------------------------------------------------ « une centaine d'année »
    if (COUNTERS.has(d) || (d === 'nombre' && ['un', 'grand', 'petit', 'certain', 'bon', 'faible', 'le', 'nouveau'].includes(v.low(i - 1)))) {
      const de = v.low(i + 1);
      if ((de === 'de' || de === "d'") && v.plain(i + 2)) {
        const an = v.of(i + 2);
        const n = tokens[i + 2]!.text;
        if (nounOnly(an) && an.every((a) => a.number === 's') && !['or', 'sorte', 'masse', 'charge', 'base', 'temps', 'monde', 'gens', 'octane', 'ordre'].includes(n) && !['de', "d'"].includes(v.low(i + 3)) && !(d === 'nombre' && v.low(i - 1) === 'le' && an.some((a) => (a.frequency ?? 0) < 5))) {
          push(tokens[i + 2]!, [inflect(v, n, (a) => a.pos === 'noun', an[0]!.gender === 'f' ? 'f' : 'm', 'p') ?? plural(n)], 'COMPTE_PLURIEL', `Après « ${tokens[i]!.text} de », le nom se met au pluriel : « {r} ».`);
        }
      }
    }

    counted(i, d);
    singularGroup(i, d);

    // ------------------------------------------------------------------ sujet + verbe
    subject(i, d);
  }
  formHits(ctx, v, push);
  return hits;

  function plural(n: string): string | undefined {
    return [`${n}s`, n.replace(/al$/u, 'aux'), n.replace(/ail$/u, 'aux'), n.replace(/(eau|eu|au)$/u, '$1x')].find((c) => c !== n && v.analyses(c).some((a) => a.pos === 'noun' && a.number === 'p'));
  }

  /** « deux hypothèse », « 15 round », « certaines musique ». */
  function counted(i: number, d: string): void {
    const numeral = NUMERALS.has(d) && d !== 'mille' && d !== 'cent';
    const digits = tokens[i]!.kind === 'number' && /^\d{1,3}(?:[ \u00a0\u202f.]?\d{3})*$/u.test(tokens[i]!.text) && Number(tokens[i]!.text.replace(/\D/gu, '')) >= 2;
    const plain = ['certaines', 'certains', 'plusieurs', 'quelques'].includes(d);
    if (!(numeral || digits || plain) || !v.glued(i) || !v.plain(i + 1)) return;
    // « page 12 », « article 5 », « en 1990 », « 5,2 » : le nombre ne compte pas le nom qui suit.
    const p = tokens[i - 1];
    if (digits && (p?.kind === 'number' || /[,./:°-]/u.test(ctx.text[tokens[i]!.start - 1] ?? '') || (p?.kind === 'word' && (v.of(i - 1).some((a) => a.pos === 'noun') || /^\p{Lu}/u.test(p.text) || ['en', 'n', 'vers', 'depuis', 'dès', 'du', 'le', 'au', 'numéro'].includes(v.low(i - 1)))))) return;
    if (['et', 'ou', 'à', ','].includes(p?.kind === 'word' ? v.low(i - 1) : (p?.text ?? '')) && (tokens[i - 2]?.kind === 'number' || NUMERALS.has(v.low(i - 2)))) return;
    if (['le', 'un', 'du', 'au', 'ce', 'premier', 'dernier'].includes(v.low(i - 1))) return;
    if (digits && /^(?:1[0-9]|20)\d\d$/u.test(tokens[i]!.text)) return;
    const word = tokens[i + 1]!.text;
    const an = v.of(i + 1);
    if (!an.length || !an.every((a) => a.number === 's' && (a.pos === 'noun' || a.pos === 'adjective')) || !an.some((a) => a.pos === 'noun') || MONTHS.has(word)) return;
    if (word.length < 3 || ['pluriel', 'rang', 'ordre', 'degré', 'cent', 'mille', 'point', 'demi', 'quart', 'pour', 'bis', 'ter', 'mi', 'fois', 'euro', 'max', 'min', 'contre', 'fan', 'quai', 'rue', 'avenue', 'boulevard', 'place', 'square', 'chemin', 'route', 'impasse', 'allée', 'cité', 'passage', 'majeur', 'mètre', 'tonne', 'watt', 'volt', 'bit', 'octet', 'hertz', 'pixel'].includes(word)) return;
    push(tokens[i + 1]!, [plural(word)], 'COMPTE_PLURIEL', `Après « ${tokens[i]!.text} », le nom se met au pluriel : « {r} ».`);
  }

  /** « le films », « un nouveaux type », « d'autre fruits ». */
  function singularGroup(i: number, d: string): void {
    if (!v.glued(i) || !v.plain(i + 1)) return;
    const an = v.of(i + 1);
    const word = tokens[i + 1]!.text;
    const next = v.of(i + 2);
    const nounNext = v.plain(i + 2) && v.glued(i + 1) && next.length > 0 && next.some((a) => a.pos === 'noun') && next.every((a) => a.pos === 'noun' || a.pos === 'adjective' || finite(a) || imperative(a));
    const before = an.some((a) => a.pos === 'adjective' && PRENOMINAL.has(a.lemma)) && an.every((a) => ['adjective', 'noun', 'pronoun', 'determiner'].includes(a.pos ?? ''));
    if ((d === 'de' || d === "d'") && (before || word.startsWith('abondant')) && an.every((a) => a.number === 's') && nounNext && next.every((a) => a.pos !== 'noun' || a.number === 'p')) {
      const gender = next.find((a) => a.pos === 'noun')!.gender === 'f' ? 'f' : 'm';
      push(tokens[i + 1]!, [inflect(v, word, (a) => a.pos === 'adjective', gender, 'p')], 'GROUPE_PLURIEL', `« ${tokens[i + 2]!.text} » est au pluriel : « {r} ».`);
      return;
    }
    const det = DETERMINERS[d];
    if ((d === 'un' || d === 'une') && v.low(i - 1) === 'et' && NUMERALS.has(v.low(i - 2))) return;
    if (det?.number !== 's' || ["l'", 'leur', 'notre', 'votre'].includes(d) || (['le', 'la'].includes(d) && BEFORE_PRONOUN.has(v.low(i - 1))) || !an.length || !an.every((a) => a.number === 'p')) return;
    // « un nouveaux type » : l'adjectif ; « le films » : le nom.
    if (before && nounNext && next.every((a) => a.pos !== 'noun' || a.number === 's')) {
      const gender = det.gender ?? (next.find((a) => a.pos === 'noun')!.gender === 'f' ? 'f' : 'm');
      push(tokens[i + 1]!, [inflect(v, word, (a) => a.pos === 'adjective', gender, 's')], 'GROUPE_SINGULIER', `Après « ${tokens[i]!.text} », il faut le singulier : « {r} ».`);
      return;
    }
    const nouns = an.filter((a) => a.pos === 'noun');
    if (!nouns.length || !an.every((a) => a.pos === 'noun' || a.pos === 'adjective') || (det.gender && !nouns.some((a) => hasGender(a, det.gender!)))) return;
    push(tokens[i + 1]!, [inflect(v, word, (a) => a.pos === 'noun', nouns[0]!.gender === 'f' ? 'f' : 'm', 's')], 'GROUPE_SINGULIER', `Après « ${tokens[i]!.text} », il faut le singulier : « {r} ».`);
  }

  function detGender(i: number, d: string): void {
    if (["l'", 'les'].includes(v.low(i - 1))) return;
    if (['le', 'la'].includes(d) && BEFORE_PRONOUN.has(v.low(i - 1))) return;
    let j = i + 1;
    let adj = -1;
    if (v.plain(j) && v.glued(j) && v.of(j).some((a) => a.pos === 'adjective' && PRENOMINAL.has(a.lemma)) && !v.of(j).some((a) => a.pos === 'noun' && !['jeune', 'vieux', 'petit', 'grand', 'autre', 'premier', 'dernier', 'même', 'seul', 'nouveau', 'gros'].includes(a.lemma)) && v.plain(j + 1)) {
      adj = j;
      j++;
    }
    if (!v.plain(j)) return;
    const an = v.of(j);
    const nouns = an.filter((a) => a.pos === 'noun');
    // Une lecture verbale est exclue après « un », « cette »… mais pas après « le », « la », « ce ».
    if (!nouns.length || an.some((a) => NOT_NOMINAL.has(a.pos ?? '') || a.pos === 'adjective' || pastParticiple(a) || a.pos === 'auxiliary' || (['le', 'la', 'ce'].includes(d) && isVerb(a)))) return;
    if (nouns.some((a) => GENDER_UNSURE.has(a.lemma) || EPICENE_USE.has(a.lemma)) || GENDER_UNSURE.has(tokens[j]!.text)) return;
    const genders = new Set(nouns.map((a) => a.gender));
    if (genders.size !== 1) return;
    const g = [...genders][0];
    if (g !== 'm' && g !== 'f') return;
    if (!nouns.every((a) => a.number !== 'p')) return;
    const noun = tokens[j]!.text;
    const vowel = /^[aeiouyéèêëàâîïôûùœh]/iu.test(tokens[i + 1]!.text);
    const own: Gender | undefined = ['mon', 'ton', 'son'].includes(d) ? (vowel ? undefined : 'm') : DETERMINERS[d]?.gender;
    const adjectives = adj >= 0 ? v.of(adj).filter((a) => a.pos === 'adjective') : [];
    const adjOk = adj < 0 || adjectives.some((a) => hasGender(a, g));
    if (own && own !== g) {
      if (!adjOk) return;
      const fix: Record<string, string> = { un: 'une', une: 'un', cet: 'cette', ce: 'cette', cette: vowel ? 'cet' : 'ce', ma: 'mon', ta: 'ton', sa: 'son', mon: 'ma', ton: 'ta', son: 'sa', aucun: 'aucune', aucune: 'aucun', le: 'la', la: 'le' };
      const r = fix[d]!;
      const text = tokens[i]!.text;
      push(tokens[i]!, [/^\p{Lu}/u.test(text) ? r[0]!.toUpperCase() + r.slice(1) : r], 'DET_GENRE', `« ${noun} » est ${g === 'f' ? 'féminin' : 'masculin'} : « {r} ».`, !['le', 'la', 'ce'].includes(d) || (nouns[0]!.frequency ?? 0) >= 6);
      return;
    }
    if (adj >= 0 && !adjOk && adjectives.length) {
      push(tokens[adj]!, [inflect(v, tokens[adj]!.text, (a) => a.pos === 'adjective', g, 's')], 'DET_GENRE', `« ${noun} » est ${g === 'f' ? 'féminin' : 'masculin'} : « {r} ».`);
    }
  }

  function pluralGroup(i: number, d: string): void {
    const det = DETERMINERS[d];
    const deAdjective = (d === 'de' || d === "d'") && v.plain(i + 1) && v.of(i + 1).some((a) => a.pos === 'adjective' && a.number === 'p' && PRENOMINAL.has(a.lemma));
    if (!(det?.number === 'p' || deAdjective) || !v.glued(i)) return;
    if (d === 'les' && BEFORE_PRONOUN.has(v.low(i - 1))) return;
    if (tokens[i]!.text.length > 1 && tokens[i]!.text === tokens[i]!.text.toUpperCase()) return;
    let j = i + 1;
    while (j < i + 3 && (tokens[j]?.kind === 'number' || NUMERALS.has(v.low(j))) && v.glued(j)) j++;
    // « les autres société », « de nouveaux talent »
    if (v.plain(j) && v.glued(j) && v.plain(j + 1) && v.of(j).some((a) => a.pos === 'adjective' && PRENOMINAL.has(a.lemma)) && v.of(j).every((a) => ['adjective', 'noun', 'pronoun', 'determiner', 'adverb'].includes(a.pos ?? '')) && v.of(j).every((a) => a.pos === 'adverb' || a.number === 'p')) {
      const an = v.of(j + 1);
      if (nounOnly(an) && an.every((a) => a.number === 's') && !MONTHS.has(v.low(j + 1)) && an.some((a) => a.pos === 'noun' && v.of(j).some((x) => x.pos === 'adjective' && (!a.gender || hasGender(x, a.gender as Gender) || a.gender === 'e')))
        && !['et', 'ou'].includes(v.low(j + 2)) && !['pluriel', 'fois', 'cent', 'mille', 'rang', 'ordre', 'degré', 'plan', 'média', 'cas'].includes(tokens[j + 1]!.text)) {
        push(tokens[j + 1]!, [plural(tokens[j + 1]!.text)], 'GROUPE_PLURIEL', `Après « ${tokens[j]!.text} », le nom se met au pluriel : « {r} ».`);
      }
      return;
    }
  }

  /** Adjectif ou participe placé après le nom : « les troupes française », « une société créé en 1990 ». */
  function afterNoun(i: number, d: string): void {
    // « la réunion eu lieu » : il manque un auxiliaire, pas un accord.
    const det = determinerAt(v, i) ?? (d === 'du' || d === 'au' ? ({ gender: 'm', number: 's' } as Determiner) : undefined);
    if (!det || !v.glued(i)) return;
    if (['le', 'la', "l'", 'les', 'leur'].includes(d) && BEFORE_PRONOUN.has(v.low(i - 1))) return;
    let j = i + 1;
    while (det.number === 'p' && j < i + 3 && (tokens[j]?.kind === 'number' || NUMERALS.has(v.low(j))) && v.glued(j)) j++;
    if (v.plain(j) && v.glued(j) && v.plain(j + 1) && v.of(j).some((a) => a.pos === 'adjective' && PRENOMINAL.has(a.lemma)) && v.of(j + 1).some((a) => a.pos === 'noun')) j++;
    if (!v.plain(j)) return;
    const head = v.of(j);
    const nouns = head.filter((a) => a.pos === 'noun');
    if (!nouns.length || !nouns.every((a) => a.number === det.number || (a.number === 'i' && det.number === 'p')) || head.some((a) => NOT_NOMINAL.has(a.pos ?? '') || TIME_NOUNS.has(a.lemma) || a.pos === 'auxiliary' || infinitive(a))) return;
    const complement = ['du', 'au', 'des', 'aux'].includes(d) || COMPLEMENT_HEADS.has(v.low(i - 1));
    // « le 28 mars prochain », « deux poids, deux mesures », « l'un de nos deux problèmes résolu ».
    if (!DETERMINERS[d] && (MONTHS.has(tokens[j]!.text) || tokens[j]!.text === 'pieds' || (tokens[j]!.text === 'mesures' && tokens[i - 1]?.text === ',') || (v.of(i - 1).some((a) => a.pos === 'determiner') && COMPLEMENT_HEADS.has(v.low(i - 2))))) return;
    if (tokens[j]!.text === 'air' || (complement && ADVERBIAL_HEADS.has(tokens[j]!.text))) return;
    if ((d === 'les' || d === 'la' || d === 'le' || d === "l'") && head.some((a) => finite(a) || infinitive(a)) && !v.opens(i) && !COMPLEMENT_HEADS.has(v.low(i - 1))) return;
    if (nouns.some((a) => GENDER_UNSURE.has(a.lemma) || EPICENE_USE.has(a.lemma))) return;
    const genders = new Set(nouns.map((a) => a.gender));
    const own = genders.size === 1 && !genders.has('e') ? ([...genders][0] as Gender) : undefined;
    if (own && det.gender && own !== det.gender) return;
    const g = own ?? (genders.size === 1 ? det.gender : undefined);
    let k = j;
    for (let step = 0; step < 3; step++) {
      if (!v.glued(k)) return;
      k++;
      if (!complement && v.adverb(k) && v.glued(k) && !['pas', 'plus', 'moins', 'non', 'aussi', 'si'].includes(v.low(k))) k++;
      if (!v.plain(k)) return;
      const an = v.of(k).filter((a) => !a.inverted);
      const word = tokens[k]!.text;
      if (word === 'eu' || !pureAdjective(an) || INVARIABLE_USE.has(word) || COLOURS.has(word) || NEVER_ATTRIBUTE.has(word)) return;
      const adjectives = an.filter(adjectival);
      if (adjectives.some((a) => hasNumber(a, det.number) && (!g || hasGender(a, g)))) continue;
      const wrongNumber = !adjectives.some((a) => hasNumber(a, det.number));
      const wrongGender = Boolean(g) && !adjectives.some((a) => hasGender(a, g!));
      // Deux désaccords à la fois : l'adjectif porte sans doute sur un autre mot.
      if (wrongNumber && wrongGender) return;
      // « les lignes grande vitesse », « un film grand public » : l'adjectif porte sur le nom qui suit.
      const after = v.of(k + 1);
      if (v.glued(k) && v.word(k + 1) && after.some((a) => a.pos === 'noun') && !after.some((a) => finite(a) || NOT_NOMINAL.has(a.pos ?? '')) && !adjectives.some(pastParticiple) && !after.some(adjectival)) return;
      if (distributed(k)) return;
      // « l'humble violette » : adjectif puis nom.
      if (head.some(adjectival) && an.some((a) => a.pos === 'noun') && !an.some(pastParticiple)) return;
      if (det.number === 's' && wrongNumber) for (let q = i - 1; q >= Math.max(v.sentence(i)[0], i - 9); q--) if (['et', 'ou', 'ni', 'comme'].includes(v.low(q))) return;
      if (earlierHead(i, adjectives)) return;
      const joined = ['et', 'ou', 'ni'].includes(v.low(i - 1));
      // « du dioxyde d'azote et des particules générés » : le masculin l'emporte.
      if (wrongGender && joined && (adjectives.every((a) => a.gender === 'm') || adjectives.some(pastParticiple))) return;
      // « à une destination, à une pensée artistiques »
      if (det.number === 's' && wrongNumber && COMPLEMENT_HEADS.has(v.low(i - 1)) && tokens[i - 2]?.text === ',') return;
      // « je revenais vers la pelouse, persuadé qu'elle… », « voguer sur les flots, accompagné de… » : c'est le sujet.
      if (/^(?:accompagné|persuadé|convaincu|certain|sûr|assuré|étonné|ravi|surpris)e?s?$/u.test(word) && (word.startsWith('accompagné') || ['que', "qu'"].includes(v.low(k + 1)))) return;
      // « il avait avec quelques amis désigné… » : participe d'« avoir ».
      if (adjectives.some(pastParticiple)) for (let q = i - 1; q >= i - 4; q--) if (AVOIR[v.low(q)] && v.of(q + 1).some((a) => a.pos === 'preposition')) return;
      // « la langue et la culture françaises », « le père ou la mère désignés »
      if (det.number === 's' && wrongNumber && (['et', 'ou', 'ni', 'comme'].includes(v.low(i - 1)) || tokens[i - 1]?.text === ',')) return;
      const target = g ?? (adjectives[0]!.gender === 'f' ? 'f' : 'm');
      const noun = tokens[j]!.text;
      if (wrongNumber) push(tokens[k]!, [inflect(v, word, adjectival, target, det.number)], det.number === 'p' ? 'GROUPE_PLURIEL' : 'GROUPE_SINGULIER', `« ${noun} » est au ${det.number === 'p' ? 'pluriel' : 'singulier'} : « {r} ».`);
      else push(tokens[k]!, [inflect(v, word, adjectival, g!, det.number)], 'GROUPE_GENRE', `« ${noun} » est ${g === 'f' ? 'féminin' : 'masculin'} : « {r} ».`);
      return;
    }
  }

  /** « national et déconcentré », « grec, étrusque et romain » : adjectifs au singulier énumérés. */
  function distributed(k: number): boolean {
    const link = tokens[k + 1];
    if (!link || !(link.text === ',' || link.text === '/' || ['et', 'ou', 'puis', 'comme', 'ainsi', 'mais'].includes(v.low(k + 1)))) return false;
    for (let q = k + 2; q <= k + 4; q++) {
      const an = v.of(q);
      if (v.word(q) && (!an.length || an.some((a) => (adjectival(a) || a.pos === 'noun') && hasNumber(a, 's')))) return true;
      if (!v.adverb(q)) return false;
    }
    return false;
  }

  /** Un nom (ou « un », « le premier ») d'avant, relié par une préposition, pourrait commander ces adjectifs. */
  function earlierHead(i: number, adjectives: Analysis[]): boolean {
    const contracted = ['des', 'aux', 'du', 'au'].includes(v.low(i));
    if (!contracted && !COMPLEMENT_HEADS.has(v.low(i - 1)) && !['et', 'ou', 'ni', 'puis'].includes(v.low(i - 1)) && tokens[i - 1]?.text !== ',') return false;
    const [from] = v.sentence(i);
    for (let k = i - 1; k >= Math.max(from, i - 14); k--) {
      const w = v.word(k);
      if (!w) {
        if (tokens[k]!.kind === 'number' || /^[«»"“”]$/u.test(tokens[k]!.text) || (tokens[k]!.text === ',' && (k === i - 1 || ['des', 'du', 'de', "d'", 'aux', 'au'].includes(v.low(k + 1))))) continue;
        return false;
      }
      const l = v.low(k);
      if (['un', 'une', 'chacun', 'chacune', 'aucun', 'aucune', 'celui', 'celle'].includes(l) && k === i - (contracted ? 1 : 2)) return true;
      if (/^\p{Lu}/u.test(w.text) && !v.opens(k)) return true;
      if (COMPLEMENT_HEADS.has(l) || DETERMINERS[l] || l === 'et' || l === 'ou') continue;
      const an = v.of(k);
      if (an.some((a) => (a.pos === 'noun' || a.pos === 'pronoun' || (a.pos === 'adjective' && PRENOMINAL.has(a.lemma))) && adjectives.some((x) => (!a.number || a.number === 'i' || hasNumber(x, a.number as Num)) && (!a.gender || a.gender === 'e' || hasGender(x, a.gender as Gender))))) return true;
      // Un verbe, une conjonction : la chaîne de compléments s'arrête là.
      if (!an.some((a) => a.pos === 'noun' || adjectival(a) || a.pos === 'adverb')) return false;
    }
    return false;
  }

  /** « la peau fine, la construction hardie, l'architecture apparaissaient » : plusieurs sujets à la file. */
  function enumerated(i: number): boolean {
    const [from] = v.sentence(i);
    let comma = -1;
    for (let q = i - 1; q >= Math.max(from, i - 4) && comma < 0; q--) if (tokens[q]!.text === ',') comma = q;
    if (comma < 0) return false;
    let q = comma - 1;
    while (q > from && tokens[q]!.text !== ',') q--;
    const first = tokens[q]!.text === ',' ? q + 1 : q;
    return tokens[q]!.text === ',' || Boolean(DETERMINERS[v.low(first)]) || v.low(first) === v.low(comma + 1);
  }

  function subject(i: number, d: string): void {
    let gender: Gender | undefined;
    let number: Num;
    let at: number;
    let label: string;
    let pronoun = false;
    let hasComplement = false;
    const sp = SUBJECT_PRONOUNS[d];
    if (sp) {
      const p = v.low(i - 1);
      if (!v.glued(i) || (!v.opens(i) && tokens[i - 1]?.kind === 'word' && (COMPLEMENT_HEADS.has(p) || ['et', 'ou', 'ni', 'avec', 'chez', 'est', 'sont'].includes(p))) || ctx.text[tokens[i]!.start - 1] === '-') return;
      ({ gender, number } = sp);
      at = i + 1;
      label = tokens[i]!.text;
      pronoun = true;
    } else {
      let start = i;
      if (['tous', 'toutes', 'tout', 'toute'].includes(d) && DETERMINERS[v.low(i + 1)]) start = i + 1;
      if (['tous', 'toutes', 'tout', 'toute'].includes(v.low(i - 1)) && DETERMINERS[d]) return;
      const group = nounGroup(v, start);
      if (!group || v.low(start) === 'aux' || (v.low(start) === 'des' && !v.opens(start))) return;
      const relativeNext = v.low(group.end + 1) === 'qui' && v.glued(group.end);
      if (!relativeNext && !clauseStart(v, i) && !afterIntroduction(v, i)) return;
      ({ gender, number } = group as { gender?: Gender; number: Num });
      const lemma = v.of(group.head).find((a) => a.pos === 'noun')?.lemma ?? '';
      if ((COLLECTIVE.has(lemma) || COLLECTIVE.has(tokens[group.head]!.text)) && !['personnes', 'gens'].includes(tokens[group.head]!.text)) return;
      if (!v.glued(group.end)) return;
      at = skipComplements(v, group.end + 1);
      if (at < 0) return;
      hasComplement = at > group.end + 1;
      // « Les figures 3 et 4 présentent » : numéros accrochés au nom.
      if (!hasComplement && number === 'p' && tokens[at]?.kind === 'number') while (tokens[at]?.kind === 'number' || (tokens[at + 1]?.kind === 'number' && (['et', 'à', 'ou'].includes(v.low(at)) || tokens[at]?.text === ','))) at++;
      label = tokens[group.head]!.text;
    }
    if (!v.word(at) || !v.glued(at - 1)) return;
    const relative = v.low(at) === 'qui' && !hasComplement && !pronoun;
    if (relative) at++;
    // « une grâce et un abandon qui rappellent », « la forme et la couleur qui changent » : sujets réunis.
    if (relative) for (let q = i - 1; q >= Math.max(v.sentence(i)[0], i - 10); q--) if (number === 's' ? ['et', 'ou', 'ni', 'comme', ','].includes(v.word(q) ? v.low(q) : tokens[q]!.text) : v.low(q) === 'que') return;
    // « La formation à six membres qui a… », « le fonds de 150 000 euros qui a… » : l'antécédent est avant.
    const inner = relative && number === 'p' && !v.opens(i - 1) && (v.of(i - 1).some((a) => a.pos === 'preposition') || (['et', 'ou', 'puis'].includes(v.low(i - 1)) && NUMERALS.has(v.low(i - 2))));
    if (inner) for (let q = i - 2; q >= Math.max(v.sentence(i)[0], i - 8); q--) if (v.of(q).some((a) => a.pos === 'noun' && hasNumber(a, 's'))) return;
    // « Trois hommes et un couffin est un film » : un titre compte pour un singulier.
    if (!relative && !pronoun && number === 'p' && v.opens(i) && determinerAt(v, i) && !DETERMINERS[d] && ['est', 'était', 'fut', 'sera'].includes(v.low(at)) && v.of(at + 1).some((a) => a.pos === 'determiner')) return;
    if (!pronoun && v.low(i - 1) === 'où' && v.low(i - 2) === 'et') return;
    // « d'autres raisons que… », « le chef des armées qui était » : un nom d'avant peut être l'antécédent.
    const guard = (written: Analysis[]): boolean => relative && (['des', 'aux'].includes(d) || COMPLEMENT_HEADS.has(v.low(i - 1)) || ['et', 'ou', 'ni'].includes(v.low(i - 1)) || tokens[i - 1]?.text === ',') && earlierHead(i, written);
    // Réfléchi (« elles se sont succédé ») : l'accord du participe dépend du complément ; celui du verbe, non.
    if (['se', "s'"].includes(v.low(at)) && !pronoun) {
      const next = v.of(at + 1);
      if (next.length && !ETRE[v.low(at + 1)] && !(relative && guard([{ ...next[0]!, pos: 'adjective', gender: 'e', number: number === 'p' ? 's' : 'p' }]))) verb(at + 1, number, label, true);
      return;
    }
    if (['me', "m'", 'te', "t'", 'nous', 'vous', 'le', 'la', 'les', "l'"].includes(v.low(at))) return;
    const link = copula(v, at);
    // « Il seront conservés » : verbe et participe au pluriel, c'est le pronom qui a perdu son « s ».
    if (pronoun && link && number === 's' && link.number === 'p' && link.afterEtre && v.plain(link.next)) {
      const an = v.of(link.next).filter((a) => !a.inverted);
      if (an.length && an.every((a) => adjectival(a) && a.number === 'p') && an.some((a) => hasGender(a, gender!))) push(tokens[i]!, [`${tokens[i]!.text}s`], 'PRONOM_PLURIEL', 'Le verbe et le participe sont au pluriel : « {r} ».', true);
      return;
    }
    if (link && link.number === number) {
      attribute(link.next, gender, number, label, guard, link.afterEtre);
      return;
    }
    if (pronoun) return;
    if (number === 's' && enumerated(i)) return;
    if (relative && guard([{ ...(v.of(at)[0] ?? {}), pos: 'adjective', gender: 'e', number: number === 'p' ? 's' : 'p' } as Analysis])) return;
    verb(at, number, label, relative);
  }

  function attribute(k: number, gender: Gender | undefined, number: Num, label: string, guard: (written: Analysis[]) => boolean, afterEtre: boolean): void {
    if (!v.plain(k) || !v.glued(k - 1)) return;
    const word = tokens[k]!.text;
    if (NEVER_ATTRIBUTE.has(word)) return;
    const an = v.of(k).filter((a) => !finite(a) && !imperative(a));
    if (v.of(k).length && v.of(k).every((a) => finite(a) || imperative(a) || (infinitive(a) && /er$/u.test(word)))) {
      // « elle avait été passer sa soirée », « ç'eût été ajouter… » : « être » vaut « aller », ou sujet réel.
      if (infinitive(v.of(k)[0]!) && (DETERMINERS[v.low(k + 1)] || v.low(k - 1) !== 'été' && v.low(k - 1) !== 'être' && !v.adverb(k - 1))) return;
      const participle = participleOf(v, word);
      if (participle && afterEtre && !guard([{ ...v.of(k)[0]!, pos: 'adjective', gender: 'e', number: 's' }])) push(tokens[k]!, gender ? [adapt(participle, gender, number)] : [adapt(participle, 'm', number), adapt(participle, 'f', number)], 'SUJET_ATTRIBUT', `Après « être », il faut le participe passé, accordé avec « ${label} » : « {r} ».`);
      return;
    }
    if (!an.length || !an.some(adjectival) || an.some((a) => NOT_NOMINAL.has(a.pos ?? '') || infinitive(a))) return;
    const lemmas = new Set(an.filter(adjectival).map((a) => a.lemma));
    // « elle est médecin », « la tour est reine » : nom attribut. Un participe l'emporte (« partie », « mort »).
    if (an.some((a) => a.pos === 'noun' && !lemmas.has(a.lemma)) && !an.some(pastParticiple)) return;
    const fits = an.filter(adjectival);
    if (fits.some((a) => hasNumber(a, number) && (!gender || hasGender(a, gender)))) return;
    if (!gender && fits.some((a) => hasNumber(a, number))) return;
    if (guard(fits)) return;
    if (!afterEtre && (INVARIABLE_USE.has(word) || COLOURS.has(word))) return;
    // « est maître chez lui », « est grand temps » : adjectif devant un nom.
    const after = v.of(k + 1);
    if (v.glued(k) && !fits.some(pastParticiple) && after.some((a) => a.pos === 'noun') && !after.some((a) => NOT_NOMINAL.has(a.pos ?? ''))) return;
    const own = fits[0]!.gender === 'f' ? 'f' : 'm';
    const fixes = gender ? [inflect(v, word, adjectival, gender, number)] : [inflect(v, word, adjectival, own, number), inflect(v, word, adjectival, own === 'f' ? 'm' : 'f', number)];
    push(tokens[k]!, fixes, 'SUJET_ATTRIBUT', `Accord avec « ${label} » : « {r} ».`, fits.some(pastParticiple) && Boolean(gender));
  }

  function adapt(participle: string, gender: Gender, number: Num): string {
    return v.analyses(participle).some((a) => pastParticiple(a) && hasGender(a, gender) && hasNumber(a, number)) ? participle : (inflect(v, participle, pastParticiple, gender, number) ?? participle);
  }

  function verb(k: number, number: Num, label: string, certain: boolean): void {
    let at = k;
    while (["n'", 'ne', 'y', 'en', 'lui', 'leur'].includes(v.low(at)) && at < k + 2) at++;
    const token = v.word(at);
    if (v.low(at - 1) === "l'") return;
    if (!token || token.elided || token.text !== token.text.toLowerCase() || ctx.text[token.end] === '-' || !v.glued(at - 1)) return;
    const an = v.of(at);
    // « Les figures montre deux courbes », « Les Français dispose de trois jours » : un complément suit, c'est bien le verbe.
    const object = v.glued(at) && (Boolean(determinerAt(v, at + 1)) || (['de', "d'"].includes(v.low(at + 1)) && Boolean(determinerAt(v, at + 2))));
    const nominal = (a: Analysis): boolean => (a.pos === 'noun' && (certain || object || Boolean(AVOIR[token.text] || ETRE[token.text]))) || (object && a.pos === 'adjective' && !hasNumber(a, number));
    if (!an.length || !an.every((a) => finite(a) || imperative(a) || nominal(a))) return;
    const third = an.filter((a) => finite(a) && a.person === 3);
    if (!third.length || third.some((a) => hasNumber(a, number))) return;
    push(token, [otherNumber(v, token.text, number)], number === 'p' ? 'SUJET_VERBE_PLURIEL' : 'SUJET_VERBE_SINGULIER', `Le sujet « ${label} » est au ${number === 'p' ? 'pluriel' : 'singulier'} : « {r} ».`);
  }
}

export { isVerb };
