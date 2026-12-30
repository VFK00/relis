/**
 * Forme du verbe et locutions figées, d'après le lexique :
 * - AVOIR_PARTICIPE : « ont décidés de », « a relatée ces faits » (rien à accorder : pas de complément avant) ;
 * - PARTICIPE_CONJUGUE : « après avoir choisit », « a put », « être servit » ;
 * - PARTICIPE_INFINITIF : « après avoir écouter », « doit être ranger » ;
 * - INFINITIF_APRES_VERBE : « il a fait livré », « on ne peut pas nié » ;
 * - PERSONNE : « le but étais », « cela nous permets », « il endommagerai » ;
 * - PASSE_SIMPLE : « il fût décidé », « elle obtenu », « elle exclue » ;
 * - LOCUTION : « à tord », « chiffre d'affaire », « du coté de ».
 */
import type { Token } from '../text/tokenize.ts';
import { preserveCase } from './types.ts';
import type { RuleContext } from './types.ts';
import { finite, hasNumber, imperative, infinitive, isVerb, participleOf, pastParticiple, type View } from './fr-view.ts';

type Push = (token: Token, fixes: Array<string | undefined>, subId: string, fr: string, sure?: boolean, last?: Token) => void;

const AVOIR_FORMS = new Set(['ai', 'as', 'a', 'avons', 'avez', 'ont', 'avais', 'avait', 'avions', 'aviez', 'avaient', 'aurai', 'auras', 'aura', 'aurons', 'aurez', 'auront', 'aurais', 'aurait', 'aurions', 'auriez', 'auraient', 'eut', 'eurent', 'eût', 'ait', 'aie', 'aient', 'ayant', 'avoir']);
const ETRE_BARE = new Set(['être', 'été', 'étant']);
/** Compléments placés avant : le participe peut s'accorder. */
const OBJECT_BEFORE = new Set(["l'", 'les', 'la', 'le', 'me', "m'", 'te', "t'", 'nous', 'vous', 'se', "s'", 'en', "qu'", 'que', 'combien', 'quel', 'quelle', 'quels', 'quelles', 'lesquels', 'lesquelles', 'laquelle', 'lequel']);
const BETWEEN = new Set(['pas', 'plus', 'jamais', 'tous', 'toutes', 'tout', 'rien', 'bien', 'mal', 'aussi', 'également', 'encore', 'déjà', 'donc', 'ainsi', 'longtemps', 'ensuite', 'souvent', 'même', 'enfin', 'alors', 'toujours', 'depuis', 'auparavant', 'non', 'très', 'trop', 'peu', 'beaucoup', 'presque', 'vite', 'ici', 'là']);
const FIRST_SECOND = new Set(['je', "j'", 'tu', 'moi', 'toi', 'nous', 'vous']);
const THIRD = new Set(['il', 'elle', 'on', 'ils', 'elles']);
/** Subjonctif imparfait pris pour un passé simple. */
const CIRCUMFLEX: Record<string, string> = { fût: 'fut', prît: 'prit', fît: 'fit', vînt: 'vint', dût: 'dut', mît: 'mit', tînt: 'tint', reçût: 'reçut', devînt: 'devint', bât: 'bat', naquît: 'naquit', mourût: 'mourut', obtînt: 'obtint', parût: 'parut', connût: 'connut', permît: 'permit' };
const SUBJUNCTIVE_CUES = new Set(['que', "qu'", 'quoique', "quoiqu'", 'bien', 'si', "s'", 'quel', 'quelle', 'quels', 'quelles', 'dût', 'fallait', 'puisse', 'sans', 'avant', 'pour', 'afin', 'où', 'dont', 'qui', 'comme', 'ne', "n'"]);

export function formHits(ctx: RuleContext, v: View, push: Push): void {
  const { tokens } = v;
  const pureParticiple = (i: number): boolean => {
    const an = v.of(i).filter((a) => !a.inverted);
    return an.length > 0 && an.some(pastParticiple) && an.every((a) => pastParticiple(a) || a.pos === 'noun' || a.pos === 'adjective');
  };
  /** Saute les adverbes entre l'auxiliaire et le verbe. */
  const skip = (from: number): number => {
    let k = from;
    while (k < from + 3 && v.word(k) && v.glued(k) && (BETWEEN.has(v.low(k)) || (v.adverb(k) && !v.of(k).some((a) => a.pos === 'preposition')))) k++;
    return k;
  };

  for (let i = 0; i < tokens.length; i++) {
    const w = v.word(i);
    if (!w) continue;
    const l = v.low(i);
    locutions(i, l);
    if (!v.glued(i)) continue;

    if (AVOIR_FORMS.has(l) && !(l === 'as' && v.low(i - 1) !== 'tu')) afterAvoir(i, l);
    if (ETRE_BARE.has(l)) afterEtre(i);
    causative(i, l);
    person(i, l);
    simplePast(i, l);
    subjunctive(i, l);
  }

  function afterAvoir(i: number, l: string): void {
    const k = skip(i + 1);
    if (!v.plain(k) || !v.glued(k - 1)) return;
    // « de catégorie A recrutés » : la lettre, pas le verbe.
    if (tokens[i]!.text === 'A' && !v.opens(i)) return;
    const word = tokens[k]!.text;
    const an = v.of(k);
    // « ayant choisit », « a put »
    if (an.length && an.every((a) => finite(a) || imperative(a) || word === 'acquit') && !an.some((a) => a.mood === 'indicative' && a.tense === 'imperfect') && /[iu]t$|^crées?$/u.test(word) && word !== 'suffit') {
      push(tokens[k]!, [participleOf(v, word)], 'PARTICIPE_CONJUGUE', `Après « ${tokens[i]!.text} », il faut le participe passé : « {r} ».`, true);
      return;
    }
    // « après avoir écouter » ; les formes conjuguées sont vues par FR_AUX_INFINITIF, sauf avec un adverbe en -ment.
    if (/er$/u.test(word) && an.some(infinitive) && !an.some((a) => a.pos === 'noun') && (['avoir', 'ayant'].includes(l) || (k > i + 1 && /ment$/u.test(v.low(k - 1))))) {
      push(tokens[k]!, [participleOf(v, word)], 'PARTICIPE_INFINITIF', `Après « ${tokens[i]!.text} », il faut le participe passé : « {r} ».`);
      return;
    }
    // « ont décidés de » : rien ne commande l'accord.
    if (!pureParticiple(k) || an.some((a) => a.pos === 'adjective') || an.some((a) => pastParticiple(a) && hasNumber(a, 's') && a.gender !== 'f')) return;
    if (l === 'a' && !v.of(i - 1).length && !v.word(i - 1)) return;
    const [from] = v.sentence(i);
    // Pronoms collés à l'auxiliaire : « il l'y a éveillée », « on les en a prévenus ».
    let c = i - 1;
    while (c >= from && ['y', 'en', 'lui', 'leur', 'ne', "n'", 'le', 'la', 'les', "l'", 'nous', 'vous', 'me', "m'", 'te', "t'", 'se', "s'"].includes(v.low(c))) {
      if (!['y', 'lui', 'leur', 'ne', "n'"].includes(v.low(c))) return;
      c--;
    }
    for (let q = c; q >= from; q--) {
      const t = v.low(q);
      if (!OBJECT_BEFORE.has(t)) continue;
      // Clitique : seulement juste avant l'auxiliaire ; « que » et « quel » : n'importe où avant.
      if (['le', 'la', 'les', "l'", 'en', 'nous', 'vous', 'me', "m'", 'te', "t'", 'se', "s'"].includes(t)) {
        continue;
      }
      // « lorsque », « je pense que » : conjonction ; seul un « que » précédé d'un nom ou d'un pronom est relatif.
      if ((t === 'que' || t === "qu'") && v.of(q - 1).length && !v.of(q - 1).some((a) => ['noun', 'adjective', 'pronoun', 'proper-noun', 'numeral'].includes(a.pos ?? '') || pastParticiple(a)) && !/^\p{Lu}/u.test(v.word(q - 1)?.text ?? '') && !['et', 'ou', 'ni', 'mais'].includes(v.low(q - 1))) continue;
      return;
    }
    // « Quelles qualités », « combien » absents ; « eue », « faite » + nom : « elle a faite sa valise ».
    const base = v.of(k).find(pastParticiple)!.lemma;
    const word2 = word.replace(/(?:es|s|e)$/u, '');
    const candidates = [word2, word.replace(/s$/u, ''), word.replace(/es$/u, ''), word.replace(/e$/u, ''), word.replace(/tes?$/u, 't')];
    push(tokens[k]!, [candidates.find((c) => v.analyses(c).some((a) => pastParticiple(a) && a.lemma === base && hasNumber(a, 's') && a.gender !== 'f'))], 'AVOIR_PARTICIPE', 'Avec « avoir », le participe reste invariable si le complément n’est pas placé avant : « {r} ».');
  }

  function afterEtre(i: number): void {
    const k = skip(i + 1);
    if (!v.plain(k) || !v.glued(k - 1)) return;
    const word = tokens[k]!.text;
    const an = v.of(k);
    if (!an.length || an.some((a) => a.pos === 'noun' || a.pos === 'adjective' || pastParticiple(a))) return;
    // « tout son être », « l'été » : les noms.
    if (['le', "l'", 'cet', 'un', 'son', 'mon', 'ton', 'notre', 'votre', 'leur', 'chaque', 'tout', "d'", 'en', 'bel', 'cet'].includes(v.low(i - 1)) && (v.low(i) !== 'être' || v.low(i - 1) !== "d'")) return;
    const conjugated = an.every((a) => finite(a) || imperative(a)) && !an.some((a) => a.tense === 'imperfect') && /[iu]t$|^crées?$/u.test(word);
    if (!conjugated && !(/er$/u.test(word) && an.some(infinitive))) return;
    // « j'ai été chercher le pain », « ç'eût été ajouter » : « être » vaut « aller », ou sujet réel.
    if (!conjugated && v.low(i) === 'été' && (["c'", "ç'", 'ce', 'ça', 'cela'].includes(v.low(i - 2)) || (v.word(k + 1) && (v.of(k + 1).some((a) => a.pos === 'determiner') || /^(?:chercher|acheter|retrouver|visiter|consulter|manger|travailler|habiter)$/u.test(word))))) return;
    const participle = participleOf(v, word);
    if (!participle) return;
    push(tokens[k]!, [participle, `${participle}e`, `${participle}s`, `${participle}es`].filter((c) => v.analyses(c).some(pastParticiple)), conjugated ? 'PARTICIPE_CONJUGUE' : 'PARTICIPE_INFINITIF', `Après « ${tokens[i]!.text} », il faut le participe passé : « {r} ».`);
  }

  /** « a fait livré », « se voit accordé une remise », « ne peut pas nié », « censé demandé ». */
  function causative(i: number, l: string): void {
    const own = v.of(i);
    const lemma = own.find((a) => isVerb(a))?.lemma ?? '';
    const p = v.low(i - 1);
    let k = i + 1;
    if (lemma === 'faire' && l !== 'faits' && l !== 'faites' && l !== 'faite') {
      // « le fait assumé », « tout à fait », « un fait avéré » : le nom.
      if (l === 'fait' && !(v.of(i - 1).some((a) => isVerb(a) && (a.lemma === 'avoir' || a.lemma === 'être') && a.pos === 'auxiliary') || ['il', 'elle', 'on', 'qui', 'se', "s'", 'ne', "n'", 'lui', 'y'].includes(p))) return;
      if (/^c/u.test(p) || ['est', 'sont', 'soit', 'était', 'étaient', 'sera', 'été'].includes(p)) return;
    } else if (['pouvoir', 'devoir'].includes(lemma) && own.every((a) => finite(a)) && own.some((a) => a.mood !== 'imperative')) {
      if (['peut', 'peuvent'].includes(l) && ctx.text[tokens[i]!.end] === '-') return;
      k = skip(k);
      // Sans adverbe, MODAL_INFINITIF s'en charge.
      if (k === i + 1) return;
    } else if (['pu', 'su', 'voulu', 'dû', 'fallu', 'souhaité', 'osé', 'préféré', 'daigné'].includes(l) && [1, 2, 3].some((n) => AVOIR_FORMS.has(v.low(i - n)))) {
      if (['par', 'comme'].includes(v.low(i + 2))) return;
    } else if (['aller', 'venir'].includes(lemma) && own.every((a) => finite(a) || imperative(a))) {
      if (!v.of(k + 1).some((a) => a.pos === 'determiner') || !v.word(k + 1)) return;
    } else if (['censé', 'censée', 'censés', 'censées'].includes(l)) {
      k = i + 1;
    } else if (l === 'voir' || ((l === 'voit' || l === 'vit' || l === 'voient' || l === 'verra') && ['se', "s'"].includes(p))) {
      if (!['se', "s'"].includes(p)) return;
      // « se voit contraint de » est juste ; avec un complément direct, il faut l'infinitif.
      if (!['le', 'la', "l'", 'les', 'un', 'une', 'des', 'son', 'sa', 'ses'].includes(v.low(k + 1))) return;
    } else return;
    if (!v.plain(k) || !v.glued(k - 1)) return;
    const word = tokens[k]!.text;
    if (!(lemma === 'faire' ? /é$/u : /é(?:e|s|es)?$/u).test(word) || !pureParticiple(k) || v.of(k).some((a) => a.pos === 'adjective' || a.pos === 'noun')) return;
    const infinitiveForm = word.replace(/é(?:e|s|es)?$/u, 'er');
    if (!v.analyses(infinitiveForm).some(infinitive)) return;
    push(tokens[k]!, [infinitiveForm], 'INFINITIF_APRES_VERBE', `Après « ${tokens[i]!.text} », il faut l’infinitif : « {r} ».`);
  }

  /** Forme de « je » ou « tu » dans une phrase qui n'a ni l'un ni l'autre. */
  function person(i: number, l: string): void {
    if (v.opens(i) || !/^\p{Ll}{2,}$/u.test(tokens[i]!.text) || tokens[i]!.elided || ctx.text[tokens[i]!.end] === '-' || l === 'as' || l === 'es' || l === 'suis') return;
    const an = v.of(i).filter((a) => !a.inverted && !(l === 'étais' && a.pos === 'noun'));
    if (!an.length || !an.every((a) => (finite(a) || imperative(a)) && (a.person === 1 || a.person === 2) && a.number === 's')) return;
    const prev = v.word(i - 1);
    if (!prev || !v.glued(i - 1)) return;
    const p = v.low(i - 1);
    const before = v.of(i - 1);
    const command = an.some(imperative);
    // Impératif possible : il faut un sujet visible juste avant.
    const clitic = ['se', "s'", 'lui', 'y', 'en', 'ne', "n'", 'leur', 'nous', 'vous', 'le', 'la', 'les', "l'"].includes(p);
    if (['te', "t'", 'me', "m'", 'être'].includes(p) || before.some((a) => a.pos === 'determiner' || a.pos === 'auxiliary') && !clitic) return;
    let owner = i - 1;
    if (clitic) {
      owner = i - 2;
      const s = v.low(owner);
      const nominal = v.of(owner).some((a) => a.pos === 'noun') && !v.of(owner).some((a) => a.pos === 'determiner' || isVerb(a)) || (/^\p{Lu}/u.test(v.word(owner)?.text ?? '') && !v.opens(owner));
      if (!(['cela', 'ça', 'qui'].includes(s) || THIRD.has(s) || (nominal && !command))) return;
    } else if (!(before.some((a) => a.pos === 'noun' || a.pos === 'adjective') || ['cela', 'ça', 'qui', 'ceci'].includes(p) || (/^\p{Lu}/u.test(prev.text) && !v.opens(i - 1)))) return;
    if (THIRD.has(p)) return;
    const [from, to] = v.sentence(i);
    for (let q = from; q < to; q++) if (FIRST_SECOND.has(v.low(q)) && !(['nous', 'vous'].includes(v.low(q)) && q === i - 1)) return;
    const own = an.filter(finite);
    const lemmas = new Set(an.map((a) => a.lemma));
    const fixes = [l.replace(/s$/u, ''), l.replace(/s$/u, 't'), l.replace(/rai$/u, 'rait'), l.replace(/rai$/u, 'ra'), l.replace(/ai$/u, 'a'), l.replace(/s$/u, 'a')]
      .filter((c) => c !== l && v.analyses(c).some((a) => finite(a) && a.person === 3 && a.number === 's' && lemmas.has(a.lemma) && a.mood !== 'subjunctive' && (own.length === 0 || own.some((o) => o.tense === a.tense || /rai$/u.test(l)))));
    if (l === 'ai') fixes.unshift('ait');
    // « les coordonnées exactes varies », « les symptômes se résumes » : sujet au pluriel.
    const owners = v.of(owner).filter((a) => a.pos === 'noun' || a.pos === 'adjective');
    if (owners.length && owners.every((a) => a.number === 'p')) fixes.unshift(...(l === 'ai' ? ['aient'] : [l.replace(/s$/u, 'nt')].filter((c) => v.analyses(c).some((a) => finite(a) && a.person === 3 && a.number === 'p' && lemmas.has(a.lemma)))));
    push(tokens[i]!, fixes, 'PERSONNE', 'Cette forme va avec « je » ou « tu » ; ici, il faut la 3e personne : « {r} ».');
  }

  /** « Il fût », « elle obtenu », « il sorti ». */
  function simplePast(i: number, l: string): void {
    const word = tokens[i]!.text;
    if (Object.hasOwn(CIRCUMFLEX, word) && ctx.text[tokens[i]!.end] !== '-') {
      const [from] = v.sentence(i);
      if (v.of(i - 1).some((a) => a.pos === 'determiner') || ['le', 'un', 'du', 'de', 'des', 'au', 'en'].includes(v.low(i - 1))) return;
      if (v.opens(i) || !v.word(i - 1)) return;
      const end = v.sentence(i)[1];
      for (let q = from; q < end; q++) if (SUBJUNCTIVE_CUES.has(v.low(q)) || CIRCUMFLEX[v.low(q)] && q !== i) return;
      push(tokens[i]!, [CIRCUMFLEX[word]], 'PASSE_SIMPLE', 'Sans « que », c’est le passé simple, sans accent circonflexe : « {r} ».');
      return;
    }
    if (!THIRD.has(l) || ctx.text[tokens[i]!.start - 1] === '-') return;
    const before = tokens[i - 1];
    if (!(v.opens(i) || (before?.kind === 'punct' && before.text === ',') || ['et', 'puis', 'mais', "qu'", 'que', 'où', "lorsqu'", 'quand', 'dont'].includes(v.low(i - 1)))) return;
    if (l.startsWith('elle') && ['que', "qu'", 'et', ','].includes(v.low(i - 1) || (before?.text ?? '')) ) return;
    if (l === 'il' && v.low(i + 1) === 'y' && v.low(i + 2) === 'eu') {
      push(tokens[i + 2]!, ['eut', 'a eu'], 'PASSE_SIMPLE', 'Il manque l’auxiliaire : « il y {r} » ou « il y a eu ».');
      return;
    }
    const k = i + 1;
    if (!v.plain(k)) return;
    const an = v.of(k).filter((a) => !a.inverted);
    if (!an.some(pastParticiple) || !an.every((a) => pastParticiple(a) || (v.opens(i) && (a.pos === 'noun' || a.pos === 'adjective')))) return;
    const lemmas = new Set(an.map((a) => a.lemma));
    const form = tokens[k]!.text.replace(/(?:es|e|s)$/u, '');
    const plural = l.endsWith('s');
    const stems = plural
      ? [form.replace(/i$/u, 'irent'), form.replace(/u$/u, 'urent'), form.replace(/é$/u, 'èrent'), form.replace(/enu$/u, 'inrent'), `${form}irent`]
      : [`${form}t`, form.replace(/enu$/u, 'int'), form.replace(/é$/u, 'a'), form.replace(/é$/u, 'e'), form.replace(/du$/u, 'dit'), form.replace(/tu$/u, 'tit'), `${tokens[k]!.text}t`];
    const good = stems.filter((c) => v.analyses(c).some((a) => finite(a) && a.person === 3 && a.mood === 'indicative' && hasNumber(a, plural ? 'p' : 's') && lemmas.has(a.lemma)));
    push(tokens[k]!, good, 'PASSE_SIMPLE', `Sans auxiliaire, il faut un verbe conjugué après « ${tokens[i]!.text} » : « {r} ».`);
  }

  /** « Cela inclue », « les autorités ne reconnaisse » : subjonctif sans rien qui l'appelle. */
  function subjunctive(i: number, l: string): void {
    if (v.opens(i) || !v.plain(i) || /ss(?:e|ent)$/u.test(l) && !/(?:ai|i)sse$/u.test(l)) return;
    const an = v.of(i).filter((a) => !a.inverted && !(['exclue', 'conclue'].includes(l) && !finite(a)));
    if (!an.length || !an.every((a) => finite(a) && a.mood === 'subjunctive' && a.tense === 'present' && a.number === 's') || !an.some((a) => a.person === 3) || an.some((a) => a.pos === 'auxiliary')) return;
    const p = v.low(i - 1);
    if (v.word(i - 1) && !v.of(i - 1).length) return;
    if (['exclue', 'conclue'].includes(l) && !(['il', 'elle', 'cela', 'on'].includes(p) || (['ne', "n'", 'se', "s'", 'y', 'en'].includes(p) && ['il', 'elle', 'cela', 'on'].includes(v.low(i - 2))))) return;
    const [from] = v.sentence(i);
    for (let q = from; q < i; q++) if (/^(?:que|qu'|qui|dont|où|quoi|quoique|quoiqu'|soit|puisse|jusqu'|lequel|laquelle|lesquels|lesquelles|auquel|vive|dieu|diable|ciel)$/u.test(v.low(q))) return;
    const lemma = an[0]!.lemma;
    const tries = [l.replace(/e$/u, 't'), l.replace(/e$/u, ''), l.replace(/aisse$/u, 'aît'), l.replace(/aisse$/u, 'ait'), l.replace(/isse$/u, 'it'), l.replace(/enne$/u, 'end'), l.replace(/ienne$/u, 'ient'), l.replace(/oive$/u, 'oit'), l.replace(/ive$/u, 'it'), l.replace(/ise$/u, 'it'), l.replace(/tte$/u, 't'), l.replace(/tte$/u, 't'), l.replace(/ève$/u, 'ève')];
    push(tokens[i]!, [tries.find((c) => c !== l && v.analyses(c).some((a) => finite(a) && a.mood === 'indicative' && a.tense === 'present' && a.person === 3 && a.number === 's' && a.lemma === lemma))], 'SUBJONCTIF_SEUL', 'Sans « que », il faut l’indicatif : « {r} ».');
  }

  function locutions(i: number, l: string): void {
    const at = (k: number): string => v.low(i + k);
    const say = (k: number, fix: string, why: string): void => {
      const token = tokens[i + k]!;
      // « Moyen Age » : un accent sur une capitale se corrige au clic, jamais d'office.
      push(token, [preserveCase(token.text, fix)], 'LOCUTION', why, !/^A/u.test(token.text));
    };
    if (l === 'à' && at(1) === 'tord') say(1, 'tort', 'On écrit « {r} » (« à tort ou à raison »).');
    else if (l === 'de' && at(1) === 'part' && ['son', 'sa', 'ses', 'leur', 'leurs'].includes(at(2))) say(1, 'par', '« De par » signifie « en raison de » : « {r} ».');
    else if (l === 'fort' && ['intérieur', 'interieur'].includes(at(1)) && ['son', 'leur', 'mon', 'ton', 'notre', 'votre'].includes(v.low(i - 1))) say(0, 'for', 'Le « for intérieur » est la conscience : « {r} ».');
    else if (['chiffre', 'chiffres', 'homme', 'hommes', 'femme', 'femmes', 'voyage', 'voyages', 'milieu', 'milieux', 'relation', 'relations', 'cabinet', 'droit', 'avocat', 'avocats', 'banque', 'quartier', 'centre'].includes(l) && at(1) === "d'" && at(2) === 'affaire') say(2, 'affaires', 'Dans cette expression, « affaires » est au pluriel : « {r} ».');
    else if (['ouvrage', 'ouvrages', 'œuvre', 'œuvres', 'objet', 'objets', 'film', 'films', 'livre', 'livres'].includes(l) && at(1) === "d'" && at(2) === 'arts') say(2, 'art', 'Dans cette expression, « art » est au singulier : « {r} ».');
    else if (l === 'entre' && at(1) === 'autre' && !['chose', 'part'].includes(at(2)) && v.of(i + 2).every((a) => a.pos !== 'noun')) say(1, 'autres', 'On écrit « entre {r} ».');
    else if (l === 'en' && at(1) === 'générale') say(1, 'général', 'L’expression est « en {r} ».');
    else if (l === 'fur' && at(1) === 'et' && at(2) === 'à' && at(3) === 'mesures') say(3, 'mesure', 'L’expression est « au fur et à {r} ».');
    else if (l === 'proprement' && at(1) === 'parlé' && v.low(i - 1) === 'à') say(1, 'parler', 'L’expression est « à proprement {r} ».');
    else if (l === 'droit' && at(1) === 'de' && at(2) === 'citer' && v.of(i - 1).some((a) => isVerb(a) || a.pos === 'adverb')) say(2, 'cité', 'L’expression est « avoir droit de {r} ».');
    else if (l === 'bon' && at(1) === 'marchés') say(1, 'marché', '« Bon marché » est invariable : « bon {r} ».');
    else if (l === 'autours' && ['de', "d'", 'du', 'des'].includes(at(1)) && !v.of(i - 1).some((a) => a.pos === 'determiner')) say(0, 'autour', 'L’adverbe s’écrit sans « s » : « {r} ».');
    else if (l === 'ensembles' && v.of(i - 1).length && v.of(i - 1).every((a) => isVerb(a))) say(0, 'ensemble', 'Ici « ensemble » est un adverbe, invariable : « {r} ».');
    else if (l === 'environs' && tokens[i - 1]?.kind === 'number') say(0, 'environ', 'Pour « à peu près », l’adverbe s’écrit sans « s » : « {r} ».');
    else if (l === "n'" && at(1) === 'hésiter' && at(2) === 'pas' && !v.of(i - 1).some((a) => infinitive(a) || a.pos === 'preposition') && v.word(i + 3)) say(1, 'hésitez', 'Conseil donné au lecteur : l’impératif est « n’{r} pas ».');
    else if (l === 'partie' && ['de', "d'", 'du', 'des'].includes(at(1)) && v.of(i - 1).some((a) => a.lemma === 'tirer' && isVerb(a))) say(0, 'parti', 'L’expression est « tirer {r} de ».');
    else if (['parti', 'partis', 'parties'].includes(l) && ['de', "d'", 'du', 'des'].includes(at(1)) && (v.adverb(i - 1) || BETWEEN.has(v.low(i - 1))) && v.of(i - 2).some((a) => a.lemma === 'faire' && isVerb(a))) say(0, 'partie', 'L’expression est « faire {r} de ».');
    else if (['succédés', 'succédées', 'succédée'].includes(l) && [1, 2, 3].some((n) => ['sont', 'est', 'étaient', 'seront', 'étant'].includes(v.low(i - n)) && ['se', "s'"].includes(v.low(i - n - 1)))) say(0, 'succédé', '« Se succéder » : le participe est invariable, « {r} ».');
    else if (['rendue', 'rendus', 'rendues'].includes(l) && at(1) === 'compte') say(0, 'rendu', '« Se rendre compte » : le participe est invariable, « {r} compte ».');
    else if (l === 'eu' && at(1) === 'lieu' && v.word(i - 1) && !/(?:^|-)(?:il|elle|on|ils|elles|t)$/u.test(v.low(i - 1)) && ![1, 2, 3, 4, 5].some((n) => AVOIR_FORMS.has(v.low(i - n)) || ['et', 'ou', 'ni'].includes(v.low(i - n)))) say(0, 'eut', 'Il manque l’auxiliaire : « {r} lieu » ou « a eu lieu ».');
    else if (['coté', 'cotés'].includes(l)) cote(i, l);
    else if (['age', 'ages'].includes(l) && ["l'", "d'", 'leur', 'leurs', 'son', 'mon', 'ton', 'notre', 'votre', 'cet', 'moyen', 'nouvel', 'bas', 'jeune', 'même', 'quel', 'les', 'des', 'en', 'troisième', 'grand', 'bel', 'un'].includes(v.low(i - 1))) say(0, l === 'age' ? 'âge' : 'âges', 'Ce mot prend un accent circonflexe : « {r} ».');
    else if (['ferma', 'ferme', 'fermé', 'fermer', 'fermera', 'fermait', 'ouvre', 'ouvrit', 'ouvert', 'ouvrir', 'ouvrira', 'rouvre', 'rouvert', 'rouvrir'].includes(l) && at(1) === 'ces' && at(2) === 'portes') say(1, 'ses', 'Le lieu ferme ou ouvre « {r} » portes : les siennes.');
    else if (l === 'de' && at(1) === 'ces' && at(2) === 'cendres' && v.of(i - 1).some((a) => a.lemma === 'renaître')) say(1, 'ses', 'L’expression est « renaître de {r} cendres ».');
  }

  function cote(i: number, l: string): void {
    const p = v.low(i - 1);
    const n = v.low(i + 1);
    const noun = l === 'coté'
      ? ['du', 'au', 'à', 'un', "l'autre", 'autre', 'chaque', 'quel', 'ce', 'son', 'mon', 'ton', 'leur', 'notre', 'votre', 'aucun', 'bon', 'mauvais', 'premier', 'second', 'le', 'de'].includes(p)
      : ['aux', 'les', 'des', 'ses', 'leurs', 'nos', 'vos', 'deux', 'quatre', 'tous', 'différents', 'plusieurs'].includes(p);
    if (!noun || (p === 'de' && !['de', "d'", 'du', 'la', 'gauche', 'droit'].includes(n) && v.word(i + 1))) return;
    push(tokens[i]!, [preserveCase(tokens[i]!.text, l === 'coté' ? 'côté' : 'côtés')], 'LOCUTION', 'Le nom prend un accent circonflexe : « {r} » (« coté » vient de « coter »).', p !== 'de' && p !== 'le');
  }
}
