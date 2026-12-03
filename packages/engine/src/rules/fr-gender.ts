/**
 * Accord en genre de l'adjectif ou du participe qui suit directement le nom
 * (« les règles précédents » → « précédentes », « un accueil chaleureuse » → « chaleureux »).
 *
 * Prudence : le nom doit être sans ambiguïté de genre, précédé d'un déterminant du même genre (ou
 * épicène) et ne pas être un complément (« le chef de la cellule compétent » : l'adjectif peut
 * s'accorder avec « chef »). L'adjectif ne doit avoir aucune autre lecture (nom, verbe conjugué).
 */
import type { Analysis, Lexicon } from '../lexicon/lexicon.ts';
import type { Token } from '../text/tokenize.ts';
import { analysesOf } from './morpho.ts';
import { lower, t, type RuleContext, type RuleHit } from './types.ts';

const FEMININE_DETERMINERS = new Set(['la', 'une', 'cette', 'ma', 'ta', 'sa']);
// « du », « au », « des », « aux » : le groupe est un complément (« la carte au trésor collée »).
const MASCULINE_DETERMINERS = new Set(['le', 'un', 'ce', 'cet']);
const NEUTRAL_DETERMINERS = new Set(['les', 'ces', 'mes', 'tes', 'ses', 'nos', 'vos', 'leurs', 'notre', 'votre', "l'"]);
/** Avant le déterminant : le groupe nominal est un complément, l'adjectif peut viser un autre nom. */
const COMPLEMENT_MARKERS = new Set(['de', "d'", 'du', 'des', 'à', 'au', 'aux', 'en', 'et', 'ou', 'par', 'pour', 'sur', 'sous', 'avec', 'dans', 'entre', 'vers', 'chez', 'sans']);

const adjectival = (a: Analysis) => a.pos === 'adjective' || ((a.pos === 'verb' || a.pos === 'auxiliary') && a.mood === 'participle' && a.tense === 'past');

function counterpart(lexicon: Lexicon, word: string, analyses: Analysis[], gender: 'm' | 'f', number: string): string | undefined {
  const lemmas = new Set(analyses.map((a) => a.lemma));
  const candidates =
    gender === 'f'
      ? [word.replace(/(s?)$/u, 'e$1'), word.replace(/eux$/u, 'euse'), word.replace(/eux$/u, 'euses'), word.replace(/if(s?)$/u, 'ive$1'), word.replace(/el(s?)$/u, 'elle$1'), word.replace(/en(s?)$/u, 'enne$1'), word.replace(/on(s?)$/u, 'onne$1'), word.replace(/er(s?)$/u, 'ère$1'), word.replace(/eur(s?)$/u, 'euse$1'), word.replace(/teur(s?)$/u, 'trice$1')]
      : [word.replace(/e(s?)$/u, '$1'), word.replace(/euse$/u, 'eux'), word.replace(/euses$/u, 'eux'), word.replace(/ive(s?)$/u, 'if$1'), word.replace(/elle(s?)$/u, 'el$1'), word.replace(/enne(s?)$/u, 'en$1'), word.replace(/onne(s?)$/u, 'on$1'), word.replace(/ère(s?)$/u, 'er$1'), word.replace(/euse(s?)$/u, 'eur$1'), word.replace(/trice(s?)$/u, 'teur$1')];
  return candidates.find(
    (c) => c !== word && analysesOf(lexicon, c).some((a) => adjectival(a) && lemmas.has(a.lemma) && (a.gender === gender || a.gender === 'e') && (a.number === number || a.number === 'i')),
  );
}

export function genderAgreementHits(ctx: RuleContext, lexicon: Lexicon): RuleHit[] {
  const tokens = ctx.significant;
  const word = (i: number): Token | undefined => (tokens[i]?.kind === 'word' ? tokens[i] : undefined);
  const glued = (a: Token, b: Token) => /^ $/u.test(ctx.text.slice(a.end, b.start));
  const hits: RuleHit[] = [];
  for (let i = 1; i + 1 < tokens.length; i++) {
    const det = word(i - 1);
    const noun = word(i);
    const adj = word(i + 1);
    if (!det || !noun || !adj || !glued(det, noun) || !glued(noun, adj) || adj.elided) continue;
    if (noun.text !== noun.text.toLowerCase() || adj.text !== adj.text.toLowerCase()) continue;
    const d = lower(det);
    if (!FEMININE_DETERMINERS.has(d) && !MASCULINE_DETERMINERS.has(d) && !NEUTRAL_DETERMINERS.has(d)) continue;
    if (COMPLEMENT_MARKERS.has(lower(word(i - 2)))) continue;
    // Le groupe se poursuit (« les règles précédents et suivantes », « une table basse en bois ») : on laisse.
    const after = lower(word(i + 2));
    if (after === 'et' || after === 'ou' || after === 'de' || after === "d'") continue;
    // Après un déterminant, une lecture verbale (« tu règles ») est exclue ; un adjectif ou un pronom ne l'est pas.
    const allNoun = analysesOf(lexicon, noun.text);
    if (allNoun.some((a) => a.pos !== 'noun' && a.pos !== 'verb')) continue;
    const nounAnalyses = allNoun.filter((a) => a.pos === 'noun');
    if (!nounAnalyses.length) continue;
    const genders = new Set(nounAnalyses.map((a) => a.gender));
    if (genders.size !== 1) continue;
    const gender = [...genders][0];
    if (gender !== 'm' && gender !== 'f') continue;
    if ((gender === 'f' && MASCULINE_DETERMINERS.has(d)) || (gender === 'm' && FEMININE_DETERMINERS.has(d))) continue;
    const number = nounAnalyses[0]!.number ?? 's';
    if (!nounAnalyses.every((a) => (a.number ?? 's') === number)) continue;
    // Adjectif pur, éventuellement substantivé (« blanc », « précédents ») ; pas de participe : il se
    // rapporte trop souvent à un autre nom (« l'évaluation du dispositif réalisée »).
    const adjAnalyses = analysesOf(lexicon, adj.text);
    const adjectives = adjAnalyses.filter((a) => a.pos === 'adjective');
    const lemmas = new Set(adjectives.map((a) => a.lemma));
    if (!adjectives.length || !adjAnalyses.every((a) => a.pos === 'adjective' || (a.pos === 'noun' && lemmas.has(a.lemma)))) continue;
    const wrong = gender === 'f' ? 'm' : 'f';
    if (!adjAnalyses.every((a) => a.gender === wrong)) continue;
    if (!adjAnalyses.some((a) => a.number === number || a.number === 'i')) continue;
    const fixed = counterpart(lexicon, adj.text, adjectives, gender, number);
    if (!fixed) continue;
    hits.push({
      offset: adj.start,
      length: adj.end - adj.start,
      message: t({ fr: `« ${noun.text} » est ${gender === 'f' ? 'féminin' : 'masculin'} : « ${fixed} ».`, en: `Gender agreement: “${fixed}”.` }, ctx.base),
      shortMessage: t({ fr: 'Accord en genre', en: 'Gender agreement' }, ctx.base),
      replacements: [fixed],
      subId: 'GENRE',
    });
  }
  return hits;
}
