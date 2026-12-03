import { STOPWORD_SETS } from '../data/stopwords.ts';
import type { Token } from '../text/tokenize.ts';
import { sentenceInitialWords } from './spelling.ts';
import { adjacentWithSpace, lower, t, type Rule, type RuleContext, type RuleHit } from './types.ts';

/* ------------------------------------------------------------------------------------------ */
/* Espaces multiples                                                                           */
/* ------------------------------------------------------------------------------------------ */
export const whitespaceRule: Rule = {
  id: 'WHITESPACE_RULE',
  description: { fr: 'Espaces multiples', en: 'Whitespace repetition', es: 'Espacios repetidos', de: 'Leerzeichen-Wiederholung' },
  category: 'TYPOGRAPHY',
  issueType: 'whitespace',
  languages: '*',
  check(ctx) {
    const hits: RuleHit[] = [];
    ctx.tokens.forEach((token, i) => {
      if (token.kind !== 'space' || !/ {2,}/.test(token.text)) return;
      const previous = ctx.tokens[i - 1];
      const next = ctx.tokens[i + 1];
      if (!previous || !next || previous.kind === 'newline' || next.kind === 'newline') return;
      hits.push({
        offset: token.start,
        length: token.end - token.start,
        message: t(
          {
            fr: 'Plusieurs espaces consécutives ont été trouvées.',
            en: 'Possible typo: you repeated a whitespace.',
            es: 'Posible error: ha repetido un espacio en blanco.',
            de: 'Möglicher Tippfehler: mehrere Leerzeichen hintereinander.',
          },
          ctx.base,
        ),
        shortMessage: t({ fr: 'Espaces multiples', en: 'Repeated whitespace', es: 'Espacios repetidos', de: 'Leerzeichen' }, ctx.base),
        replacements: [' '],
        safe: true,
      });
    });
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Mot répété (« le le »)                                                                      */
/* ------------------------------------------------------------------------------------------ */
const REPEAT_EXCEPTIONS: Record<string, Set<string>> = {
  // « le premier premier ministre » : deux sens différents, souvent voulu.
  // « faire faire » (faire exécuter), « à qui mieux mieux » : correct.
  fr: new Set(['nous', 'vous', 'si', 'très', 'non', 'oui', 'bla', 'ha', 'hi', 'pan', 'toc', 'tic', 'tac', 'cha', 'premier', 'première', 'faire', 'mieux']),
  en: new Set(['had', 'that', 'is', 'very', 'no', 'yes', 'ha', 'bye', 'bla', 'blah', 'ho']),
  es: new Set(['no', 'sí', 'muy', 'ja', 'bla']),
  de: new Set(['die', 'das', 'der', 'sie', 'ja', 'nein', 'bla']),
};

export const wordRepeatRule: Rule = {
  id: 'WORD_REPEAT_RULE',
  description: { fr: 'Mot répété', en: 'Word repetition (e.g. "will will")', es: 'Palabra repetida', de: 'Wortwiederholung' },
  category: 'MISC',
  issueType: 'duplication',
  languages: '*',
  check(ctx) {
    const hits: RuleHit[] = [];
    const words = ctx.significant;
    for (let i = 0; i + 1 < words.length; i++) {
      const a = words[i]!;
      const b = words[i + 1]!;
      // Forme élidée répétée : « c'est c'est », « j'ai j'ai ».
      const c = words[i + 2];
      const d = words[i + 3];
      // Titre à majuscule en milieu de phrase (« Memphis Tennessee, D'accord d'accord ») : voulu.
      const titleCase = /^\p{Lu}/u.test(a.text) && !sentenceInitialWords(ctx).has(a);
      if (!titleCase && a.elided && c?.elided && d && lower(a) === lower(c) && lower(b) === lower(d) && a.end === b.start && c.end === d.start && adjacentWithSpace(ctx, b, c)) {
        hits.push({
          offset: a.start,
          length: d.end - a.start,
          message: t({ fr: '« {w} » est répété deux fois de suite.', en: 'Possible typo: you repeated a word.', es: 'Posible error: ha repetido una palabra.', de: 'Möglicher Tippfehler: ein Wort wird wiederholt.' }, ctx.base, { w: a.text + b.text }),
          shortMessage: t({ fr: 'Mot répété', en: 'Word repetition', es: 'Palabra repetida', de: 'Wortwiederholung' }, ctx.base),
          replacements: [a.text + b.text],
          safe: true,
        });
        i += 3;
        continue;
      }
      if (a.kind !== 'word' || b.kind !== 'word' || a.elided || b.elided) continue;
      if (lower(a) !== lower(b) || !adjacentWithSpace(ctx, a, b)) continue;
      if (REPEAT_EXCEPTIONS[ctx.base]?.has(lower(a))) continue;
      if (ctx.base === 'fr') {
        // « en en mettant » : préposition du gérondif + pronom « en ».
        if (lower(a) === 'en' && /ant$/u.test(words[i + 2]?.text ?? '')) continue;
        // Nom trinomial (« Phalacrocorax carbo carbo ») : genre à majuscule juste avant.
        const genus = words[i - 1];
        if (genus?.kind === 'word' && /^\p{Lu}\p{Ll}+$/u.test(genus.text) && !sentenceInitialWords(ctx).has(genus) && /^\p{Ll}{4,}$/u.test(a.text)) continue;
      }
      // Noms propres et noms scientifiques (« Duran Duran », « Jar Jar Binks », « Modiolus modiolus ») :
      // une majuscule ailleurs qu'en tête de phrase indique un nom, pas une faute de frappe.
      if (/^\p{Lu}/u.test(b.text) || (/^\p{Lu}/u.test(a.text) && !sentenceInitialWords(ctx).has(a))) continue;
      hits.push({
        offset: a.start,
        length: b.end - a.start,
        message: t(
          {
            fr: 'Le mot « {w} » est répété deux fois de suite.',
            en: 'Possible typo: you repeated a word.',
            es: 'Posible error: ha repetido una palabra.',
            de: 'Möglicher Tippfehler: ein Wort wird wiederholt.',
          },
          ctx.base,
          { w: a.text },
        ),
        shortMessage: t({ fr: 'Mot répété', en: 'Word repetition', es: 'Palabra repetida', de: 'Wortwiederholung' }, ctx.base),
        replacements: [a.text],
        safe: true,
      });
      i++;
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Majuscule en début de phrase                                                                */
/* ------------------------------------------------------------------------------------------ */
const OPENING = new Set(['«', '"', '“', '„', '(', '[', '—', '–', '-', '¿', '¡', "'", '‘']);

export const uppercaseSentenceStartRule: Rule = {
  id: 'UPPERCASE_SENTENCE_START',
  description: {
    fr: 'Majuscule en début de phrase',
    en: 'Checks that a sentence starts with an uppercase letter',
    es: 'Mayúscula al comienzo de la oración',
    de: 'Großschreibung am Satzanfang',
  },
  category: 'CASING',
  issueType: 'typographical',
  languages: '*',
  check(ctx) {
    const hits: RuleHit[] = [];
    ctx.sentences.forEach((sentence, index) => {
      if (index === 0 && ctx.continuesPreviousLine) return;
      let first: Token | undefined;
      let listItem = false;
      for (let i = sentence.tokenStart; i < sentence.tokenEnd; i++) {
        const token = ctx.tokens[i]!;
        if (token.kind === 'space') continue;
        // Élément de liste (« - au niveau de l'entreprise ; ») : la minuscule est d'usage.
        if (token.kind === 'punct' && /^[-–—•]$/.test(token.text)) listItem = true;
        if (token.kind === 'punct' && OPENING.has(token.text)) continue;
        if (token.kind === 'punct' && token.text === '•') continue;
        if (token.kind === 'word') first = token;
        break;
      }
      if (listItem && ctx.base === 'fr') return;
      // Après « ! », « ? » ou « … », la phrase peut continuer en minuscule (« Oh ! pas avant midi »,
      // « Hélas ! je ne savais pas ») : usage correct en français, on ne le signale pas.
      if (ctx.base === 'fr' && index > 0) {
        const before = ctx.text.slice(0, sentence.start).trimEnd();
        if (/[!?…]$|\.\.\.$/.test(before.replace(/[»"”’)\]]+$/u, ''))) return;
      }
      if (!first || first.elided) {
        // « l'arbre… » : on regarde le préfixe élidé lui-même.
        if (first?.elided && /^\p{Ll}/u.test(first.text)) {
          hits.push(capitalizeHit(ctx, first));
        }
        return;
      }
      const text = first.text;
      if (!/^\p{Ll}/u.test(text)) return;
      if (/\p{Lu}/u.test(text.slice(1))) return; // iPhone, eBay…
      hits.push(capitalizeHit(ctx, first));
    });
    return hits;
  },
};

function capitalizeHit(ctx: RuleContext, token: Token): RuleHit {
  return {
    offset: token.start,
    length: token.end - token.start,
    message: t(
      {
        fr: 'Cette phrase ne commence pas par une majuscule.',
        en: 'This sentence does not start with an uppercase letter.',
        es: 'Esta oración no comienza con mayúscula.',
        de: 'Dieser Satz fängt nicht mit einem großgeschriebenen Wort an.',
      },
      ctx.base,
    ),
    shortMessage: t({ fr: 'Majuscule manquante', en: 'Uppercase', es: 'Mayúscula', de: 'Großschreibung' }, ctx.base),
    replacements: [token.text.charAt(0).toUpperCase() + token.text.slice(1)],
    safe: true,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Espaces autour de la ponctuation                                                            */
/* ------------------------------------------------------------------------------------------ */
const SPACING_MESSAGES = {
  before: {
    fr: 'Il ne faut pas d’espace avant « {p} ».',
    en: "Don't put a space before the {p}.",
    es: 'No se pone espacio antes de «{p}».',
    de: 'Vor „{p}“ steht kein Leerzeichen.',
  },
  after: {
    fr: 'Il ne faut pas d’espace après « {p} ».',
    en: "Don't put a space after the {p}.",
    es: 'No se pone espacio después de «{p}».',
    de: 'Nach „{p}“ steht kein Leerzeichen.',
  },
  missing: {
    fr: 'Il manque une espace après « {p} ».',
    en: 'Add a space after the {p}.',
    es: 'Falta un espacio después de «{p}».',
    de: 'Nach „{p}“ fehlt ein Leerzeichen.',
  },
};

export const punctuationSpacingRule: Rule = {
  id: 'COMMA_PARENTHESIS_WHITESPACE',
  description: {
    fr: 'Espaces autour de la ponctuation',
    en: 'Use of whitespace before comma and before/after parentheses',
    es: 'Espacios alrededor de la puntuación',
    de: 'Leerzeichen um Satzzeichen',
  },
  category: 'TYPOGRAPHY',
  issueType: 'whitespace',
  languages: '*',
  check(ctx) {
    const hits: RuleHit[] = [];
    const tokens = ctx.tokens;
    const french = ctx.base === 'fr';
    const noSpaceBefore = new Set([',', '.', ')', ']', '}', ...(french ? [] : [';', ':', '!', '?'])]);
    const short = t({ fr: 'Espace superflue', en: 'Whitespace', es: 'Espacio', de: 'Leerzeichen' }, ctx.base);
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!;
      if (token.kind !== 'punct') continue;
      const previous = tokens[i - 1];
      const beforePrevious = tokens[i - 2];
      const next = tokens[i + 1];
      // Espace avant « , . ) »
      if (
        noSpaceBefore.has(token.text) &&
        previous?.kind === 'space' &&
        beforePrevious &&
        (beforePrevious.kind === 'word' || beforePrevious.kind === 'number' || (beforePrevious.kind === 'punct' && /[)\]»”"]/.test(beforePrevious.text))) &&
        !(token.text === '.' && next?.kind === 'number') &&
        !(token.text === '.' && next?.kind === 'punct' && next.text === '.') &&
        // Lettres isolées séparées par des points (« e . a . a ») : jeu de lettres, pas du texte.
        !(token.text === '.' && beforePrevious.kind === 'word' && [...beforePrevious.text].length === 1 && (tokens[i - 3]?.kind === 'space' || i < 3))
      ) {
        // « demain ;matin » : l'espace est du mauvais côté, on la déplace en une seule correction
        // (sinon une deuxième alerte « espace manquante » suivait la première). Pour le point,
        // seulement devant une majuscule (« monde .Bonjour », mais « un fichier .txt »).
        const glued = next?.kind === 'word' && (token.text === '.' ? /^\p{Lu}\p{Ll}/u.test(next.text) : /^\p{L}/u.test(next.text));
        hits.push({
          offset: previous.start,
          length: token.end - previous.start,
          message: t(SPACING_MESSAGES.before, ctx.base, { p: token.text }),
          shortMessage: short,
          replacements: [glued ? `${token.text} ` : token.text],
          safe: true,
        });
        continue;
      }
      // Espace après « ( [ »
      if ((token.text === '(' || token.text === '[') && next?.kind === 'space' && tokens[i + 2]?.kind === 'word' && !next.text.includes('\n')) {
        hits.push({
          offset: token.start,
          length: next.end - token.start,
          message: t(SPACING_MESSAGES.after, ctx.base, { p: token.text }),
          shortMessage: short,
          replacements: [token.text],
          safe: true,
        });
        continue;
      }
      // Espace manquante après « , ; ! ? »
      if (next?.kind === 'word' && /^\p{L}/u.test(next.text)) {
        const missingAfter =
          token.text === ',' ||
          (!french && token.text === ';') ||
          (!french && (token.text === '!' || token.text === '?') && /^\p{Lu}/u.test(next.text));
        const missingAfterPeriod =
          token.text === '.' &&
          previous?.kind === 'word' &&
          [...previous.text].length >= 2 &&
          /^\p{Lu}\p{Ll}/u.test(next.text) &&
          previous.text !== previous.text.toUpperCase();
        if (missingAfter || missingAfterPeriod) {
          hits.push({
            offset: token.start,
            length: token.end - token.start,
            message: t(SPACING_MESSAGES.missing, ctx.base, { p: token.text }),
            shortMessage: t({ fr: 'Espace manquante', en: 'Missing space', es: 'Falta un espacio', de: 'Leerzeichen fehlt' }, ctx.base),
            replacements: [`${token.text} `],
            safe: true,
          });
        }
      }
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Ponctuation doublée                                                                         */
/* ------------------------------------------------------------------------------------------ */
export const doublePunctuationRule: Rule = {
  id: 'DOUBLE_PUNCTUATION',
  description: { fr: 'Ponctuation doublée', en: 'Use of two consecutive dots or commas', es: 'Puntuación doble', de: 'Doppelte Satzzeichen' },
  category: 'PUNCTUATION',
  issueType: 'typographical',
  languages: '*',
  check(ctx) {
    const hits: RuleHit[] = [];
    const tokens = ctx.tokens;
    const message = t(
      {
        fr: 'Deux signes de ponctuation identiques se suivent.',
        en: 'Two consecutive punctuation marks.',
        es: 'Dos signos de puntuación consecutivos.',
        de: 'Zwei aufeinanderfolgende Satzzeichen.',
      },
      ctx.base,
    );
    const short = t({ fr: 'Ponctuation doublée', en: 'Double punctuation', es: 'Puntuación doble', de: 'Doppelte Satzzeichen' }, ctx.base);
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!;
      if (token.kind !== 'punct') continue;
      if (token.text === '..') {
        hits.push({ offset: token.start, length: 2, message, shortMessage: short, replacements: ['.', '…'] });
        continue;
      }
      const next = tokens[i + 1];
      if ((token.text === ',' || token.text === ';') && next?.kind === 'punct' && next.text === token.text) {
        let j = i + 1;
        while (tokens[j + 1]?.kind === 'punct' && tokens[j + 1]!.text === token.text) j++;
        hits.push({ offset: token.start, length: tokens[j]!.end - token.start, message, shortMessage: short, replacements: [token.text], safe: true });
        i = j;
      }
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Parenthèses et guillemets non appariés                                                      */
/* ------------------------------------------------------------------------------------------ */
const PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}', '«': '»', '“': '”' };
const CLOSERS: Record<string, string> = { ')': '(', ']': '[', '}': '{', '»': '«', '”': '“' };

export const unpairedBracketsRule: Rule = {
  id: 'UNPAIRED_BRACKETS',
  description: { fr: 'Symboles non appariés', en: 'Unpaired braces, brackets, quotation marks and similar symbols', es: 'Símbolos sin pareja', de: 'Paarige Zeichen' },
  category: 'PUNCTUATION',
  issueType: 'typographical',
  languages: '*',
  check(ctx) {
    const hits: RuleHit[] = [];
    // Ouvrants en attente, avec leur index (évite un tokens.indexOf par ouvrant à la fin).
    const stack: Array<{ token: Token; index: number }> = [];
    const tokens = ctx.tokens;
    const straightQuotes: Token[] = [];
    const message = (symbol: string) =>
      t(
        {
          fr: 'Symbole non apparié : « {s} » semble manquer.',
          en: 'Unpaired symbol: ‘{s}’ seems to be missing.',
          es: 'Símbolo sin pareja: parece que falta «{s}».',
          de: 'Unpaariges Zeichen: „{s}“ scheint zu fehlen.',
        },
        ctx.base,
        { s: symbol },
      );
    const short = t({ fr: 'Symbole non apparié', en: 'Unpaired symbol', es: 'Símbolo sin pareja', de: 'Unpaariges Zeichen' }, ctx.base);
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!;
      if (token.kind !== 'punct') continue;
      if (token.text === '"') {
        straightQuotes.push(token);
        continue;
      }
      if (PAIRS[token.text]) {
        stack.push({ token, index: i });
        continue;
      }
      const opener = CLOSERS[token.text];
      if (!opener) continue;
      const previous = tokens[i - 1];
      // Puces « 1) », « a) » en début de ligne et émoticônes « :) ».
      const isListMarker = token.text === ')' && previous && (previous.kind === 'number' || (previous.kind === 'word' && previous.text.length === 1)) && (tokens[i - 2] === undefined || tokens[i - 2]!.kind === 'newline');
      const isSmiley = token.text === ')' && previous?.kind === 'punct' && /^[:;\-]$/.test(previous.text);
      if (isListMarker || isSmiley) continue;
      // Recherche depuis le sommet : presque toujours immédiate (avant : copie de toute la pile à
      // chaque fermant, quadratique sur des parenthèses imbriquées).
      let index = stack.length - 1;
      while (index >= 0 && stack[index]!.token.text !== opener) index--;
      if (index === -1) {
        hits.push({ offset: token.start, length: token.end - token.start, message: message(opener), shortMessage: short, replacements: [] });
      } else {
        stack.splice(index, 1);
      }
    }
    for (const { token, index } of stack) {
      const previous = tokens[index - 1];
      if (token.text === '(' && previous?.kind === 'punct' && /^[:;]$/.test(previous.text)) continue; // « :( »
      hits.push({ offset: token.start, length: token.end - token.start, message: message(PAIRS[token.text]!), shortMessage: short, replacements: [] });
    }
    if (straightQuotes.length % 2 === 1) {
      const last = straightQuotes[straightQuotes.length - 1]!;
      hits.push({ offset: last.start, length: 1, message: message('"'), shortMessage: short, replacements: [] });
    }
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Typographie : points de suspension, apostrophe, guillemets, tirets                          */
/* ------------------------------------------------------------------------------------------ */
export const ellipsisRule: Rule = {
  id: 'ELLIPSIS',
  description: { fr: 'Points de suspension typographiques (…)', en: 'Typographic ellipsis (…)', es: 'Puntos suspensivos (…)', de: 'Auslassungspunkte (…)' },
  category: 'TYPOGRAPHY',
  issueType: 'typographical',
  languages: '*',
  check(ctx) {
    if (ctx.base !== 'fr' && ctx.level !== 'picky') return [];
    return ctx.tokens
      // « etc... » : la règle française propose « etc. » (jamais « etc… »).
      .filter((token) => token.kind === 'punct' && token.text === '...' && !(ctx.base === 'fr' && /\betc\s*$/i.test(ctx.text.slice(Math.max(0, token.start - 6), token.start))))
      .map((token) => ({
        offset: token.start,
        length: 3,
        message: t(
          {
            fr: 'Les points de suspension s’écrivent avec le caractère dédié « … ».',
            en: 'Consider using the typographic ellipsis character “…”.',
            es: 'Use el carácter tipográfico de puntos suspensivos «…».',
            de: 'Verwenden Sie das typografische Auslassungszeichen „…“.',
          },
          ctx.base,
        ),
        shortMessage: t({ fr: 'Points de suspension', en: 'Ellipsis', es: 'Puntos suspensivos', de: 'Auslassungspunkte' }, ctx.base),
        replacements: ['…'],
        safe: true,
      }));
  },
};

export const typographicApostropheRule: Rule = {
  id: 'TYPOGRAPHIC_APOSTROPHE',
  description: { fr: 'Apostrophe typographique (’)', en: 'Typographic apostrophe (’)', es: 'Apóstrofo tipográfico (’)', de: 'Typografischer Apostroph (’)' },
  category: 'TYPOGRAPHY',
  issueType: 'typographical',
  languages: '*',
  picky: true,
  check(ctx) {
    const hits: RuleHit[] = [];
    for (const token of ctx.tokens) {
      if (token.kind !== 'word') continue;
      let index = token.text.indexOf("'");
      while (index !== -1) {
        hits.push({
          offset: token.start + index,
          length: 1,
          message: t(
            {
              fr: 'En typographie soignée, l’apostrophe droite « \' » se remplace par « ’ ».',
              en: "Consider using the typographic apostrophe ’ instead of '.",
              es: "Considere usar el apóstrofo tipográfico ’ en lugar de '.",
              de: "Verwenden Sie den typografischen Apostroph ’ statt '.",
            },
            ctx.base,
          ),
          shortMessage: t({ fr: 'Apostrophe', en: 'Apostrophe', es: 'Apóstrofo', de: 'Apostroph' }, ctx.base),
          replacements: ['’'],
          safe: true,
        });
        index = token.text.indexOf("'", index + 1);
      }
    }
    return hits;
  },
};

export const typographicQuotesRule: Rule = {
  id: 'TYPOGRAPHIC_QUOTES',
  description: { fr: 'Guillemets typographiques', en: 'Typographic quotation marks', es: 'Comillas tipográficas', de: 'Typografische Anführungszeichen' },
  category: 'TYPOGRAPHY',
  issueType: 'typographical',
  languages: '*',
  picky: true,
  check(ctx) {
    const hits: RuleHit[] = [];
    const re = /"([^"\n]{1,300})"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(ctx.text)) !== null) {
      const inner = m[1]!.trim();
      if (!inner) continue;
      const replacement =
        ctx.base === 'fr' ? `« ${inner} »` : ctx.base === 'de' ? `„${inner}“` : ctx.base === 'es' ? `«${inner}»` : `“${inner}”`;
      hits.push({
        offset: m.index,
        length: m[0].length,
        message: t(
          {
            fr: 'En français, on emploie les guillemets typographiques « ».',
            en: 'Consider using typographic quotation marks.',
            es: 'En español se recomiendan las comillas angulares « ».',
            de: 'Im Deutschen werden typografische Anführungszeichen „ “ empfohlen.',
          },
          ctx.base,
        ),
        shortMessage: t({ fr: 'Guillemets', en: 'Quotation marks', es: 'Comillas', de: 'Anführungszeichen' }, ctx.base),
        replacements: [replacement],
        safe: true,
      });
    }
    return hits;
  },
};

export const dashRule: Rule = {
  id: 'DASH_RULE',
  description: { fr: 'Tiret d’incise (–)', en: 'Dash instead of hyphen', es: 'Raya en lugar de guion', de: 'Gedankenstrich statt Bindestrich' },
  category: 'TYPOGRAPHY',
  issueType: 'typographical',
  languages: '*',
  picky: true,
  check(ctx) {
    const hits: RuleHit[] = [];
    ctx.tokens.forEach((token, i) => {
      if (token.kind !== 'punct' || token.text !== '-') return;
      const before = ctx.tokens[i - 1];
      const after = ctx.tokens[i + 1];
      const beforeWord = ctx.tokens[i - 2];
      if (before?.kind !== 'space' || after?.kind !== 'space' || !beforeWord || beforeWord.kind === 'newline') return;
      hits.push({
        offset: token.start,
        length: 1,
        message: t(
          {
            fr: 'Pour une incise, préférez le tiret demi-cadratin « – » au trait d’union.',
            en: 'Consider using an en dash “–” instead of a hyphen.',
            es: 'Use una raya o semirraya en lugar de un guion.',
            de: 'Verwenden Sie einen Gedankenstrich „–“ statt eines Bindestrichs.',
          },
          ctx.base,
        ),
        shortMessage: t({ fr: 'Tiret', en: 'Dash', es: 'Raya', de: 'Gedankenstrich' }, ctx.base),
        replacements: ['–'],
        safe: true,
      });
    });
    return hits;
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Style : phrases longues, répétitions, ponctuation expressive                                */
/* ------------------------------------------------------------------------------------------ */
export const tooLongSentenceRule: Rule = {
  id: 'TOO_LONG_SENTENCE',
  description: { fr: 'Phrase très longue', en: 'Readability: sentence over 40 words', es: 'Oración muy larga', de: 'Sehr langer Satz' },
  category: 'STYLE',
  issueType: 'style',
  languages: '*',
  check(ctx) {
    const limit = ctx.level === 'picky' ? 30 : 40;
    const hits: RuleHit[] = [];
    for (const sentence of ctx.sentences) {
      let count = 0;
      for (let i = sentence.tokenStart; i < sentence.tokenEnd; i++) if (ctx.tokens[i]!.kind === 'word' && !ctx.tokens[i]!.elided) count++;
      if (count <= limit) continue;
      hits.push({
        offset: sentence.start,
        length: sentence.end - sentence.start,
        message: t(
          {
            fr: 'Cette phrase est très longue ({n} mots). Pensez à la scinder pour faciliter la lecture.',
            en: 'This sentence is very long ({n} words). Consider splitting it.',
            es: 'Esta oración es muy larga ({n} palabras). Considere dividirla.',
            de: 'Dieser Satz ist sehr lang ({n} Wörter). Erwägen Sie, ihn zu teilen.',
          },
          ctx.base,
          { n: String(count) },
        ),
        shortMessage: t({ fr: 'Phrase longue', en: 'Long sentence', es: 'Oración larga', de: 'Langer Satz' }, ctx.base),
        replacements: [],
      });
    }
    return hits;
  },
};

export const repeatedWordStyleRule: Rule = {
  id: 'STYLE_REPEATED_WORD',
  description: { fr: 'Répétition d’un mot à faible distance', en: 'Style: repeated word nearby', es: 'Repetición de una palabra cercana', de: 'Wortwiederholung in kurzem Abstand' },
  category: 'REPETITIONS_STYLE',
  issueType: 'style',
  languages: '*',
  check(ctx) {
    const hits: RuleHit[] = [];
    const window = 15;
    const stop = STOPWORD_SETS[ctx.base];
    const words = ctx.tokens.filter((tok) => tok.kind === 'word' && !tok.elided);
    const lastSeen = new Map<string, number>();
    words.forEach((word, index) => {
      const key = lower(word);
      if ([...key].length < 5 || stop.has(key)) return;
      const previous = lastSeen.get(key);
      lastSeen.set(key, index);
      if (previous === undefined || index - previous > window || index - previous === 1) return;
      hits.push({
        offset: word.start,
        length: word.end - word.start,
        message: t(
          {
            fr: 'Le mot « {w} » apparaît déjà peu avant. Un synonyme pourrait alléger le texte.',
            en: 'The word “{w}” was used shortly before. Consider a synonym.',
            es: 'La palabra «{w}» se ha usado poco antes. Considere un sinónimo.',
            de: 'Das Wort „{w}“ wurde kurz zuvor verwendet. Erwägen Sie ein Synonym.',
          },
          ctx.base,
          { w: word.text },
        ),
        shortMessage: t({ fr: 'Répétition', en: 'Repetition', es: 'Repetición', de: 'Wiederholung' }, ctx.base),
        replacements: [],
      });
    });
    return hits;
  },
};

export const expressivePunctuationRule: Rule = {
  id: 'MULTIPLE_PUNCTUATION_STYLE',
  description: { fr: 'Ponctuation expressive répétée', en: 'Repeated exclamation or question marks', es: 'Signos repetidos', de: 'Wiederholte Satzzeichen' },
  category: 'STYLE',
  issueType: 'style',
  languages: '*',
  check(ctx) {
    return ctx.tokens
      .filter((token) => token.kind === 'punct' && /^(!{2,}|\?{2,})$/.test(token.text))
      .map((token) => ({
        offset: token.start,
        length: token.end - token.start,
        message: t(
          {
            fr: 'Un seul signe suffit dans un texte soutenu.',
            en: 'In formal writing, a single mark is enough.',
            es: 'En un texto formal basta con un solo signo.',
            de: 'In formellen Texten genügt ein einzelnes Zeichen.',
          },
          ctx.base,
        ),
        shortMessage: t({ fr: 'Ponctuation répétée', en: 'Repeated punctuation', es: 'Signos repetidos', de: 'Wiederholte Zeichen' }, ctx.base),
        replacements: [token.text.charAt(0)],
      }));
  },
};

export const GENERIC_RULES: Rule[] = [
  whitespaceRule,
  wordRepeatRule,
  uppercaseSentenceStartRule,
  punctuationSpacingRule,
  doublePunctuationRule,
  unpairedBracketsRule,
  ellipsisRule,
  typographicApostropheRule,
  typographicQuotesRule,
  dashRule,
  tooLongSentenceRule,
  repeatedWordStyleRule,
  expressivePunctuationRule,
];

export { sentenceInitialWords };
