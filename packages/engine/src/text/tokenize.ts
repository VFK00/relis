/**
 * Tokenisation et découpage en phrases.
 *
 * Les positions (`start`/`end`) sont des index en unités de code UTF-16 : ce sont les index
 * natifs des chaînes JavaScript (`RegExp.lastIndex`, `String.prototype.slice`). Le drapeau `u`
 * des expressions régulières garantit qu'une paire de substitution (émoji, caractère hors BMP)
 * n'est jamais coupée en deux, tout en conservant des index UTF-16.
 */

export type TokenKind = 'word' | 'number' | 'space' | 'newline' | 'punct' | 'url' | 'email' | 'mention' | 'emoji' | 'symbol';

export interface Token {
  kind: TokenKind;
  text: string;
  /** Index UTF-16 du premier caractère. */
  start: number;
  /** Index UTF-16 suivant le dernier caractère (exclusif). */
  end: number;
  /** Préfixe élidé français (`l'`, `qu'`, `j'`…). */
  elided?: boolean;
}

export interface Sentence {
  start: number;
  end: number;
  /** Index (dans le tableau de tokens) du premier token de la phrase. */
  tokenStart: number;
  /** Index du token suivant le dernier token de la phrase (exclusif). */
  tokenEnd: number;
}

const TOKEN_RE = new RegExp(
  [
    String.raw`(?<url>(?:https?:\/\/|ftp:\/\/|www\.)[^\s<>"«»]*[^\s<>"«».,;:!?)\]}'’])`,
    // Longueurs bornées (64 avant « @ », comme la norme) : sans cela, « a.a.a.a… » fait
    // revenir le moteur d'expressions en arrière à chaque position (temps quadratique).
    String.raw`(?<email>[\p{L}\p{N}._%+\-]{1,64}@[\p{L}\p{N}\-]{1,63}(?:\.[\p{L}\p{N}\-]{1,63}){0,8}\.\p{L}{2,24})`,
    String.raw`(?<mention>[@#][\p{L}\p{N}_]+)`,
    String.raw`(?<emoji>\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*)`,
    // Un mot commence par une lettre (pas par un accent isolé) et peut contenir des caractères
    // invisibles copiés du web (trait d'union conditionnel U+00AD, chasse nulle, nul) sans être coupé.
    String.raw`(?<word>\p{L}[\p{L}\p{M}­​‌‍⁠\u0000]*(?:[\-'’]\p{L}[\p{L}\p{M}­​‌‍⁠\u0000]*)*)`,
    String.raw`(?<number>\p{N}+(?:[.,:\/]\p{N}+)*(?:\p{L}{1,3}(?!\p{L}))?)`,
    String.raw`(?<newline>\r\n|\r|\n|\u2028|\u2029)`,
    String.raw`(?<space>[\t        ]+)`,
    String.raw`(?<punct>\.{2,}|[!?]{2,}|[.,;:!?…«»"“”„‘’'()\[\]{}\-–—\/¿¡])`,
    String.raw`(?<symbol>[\s\S])`,
  ].join('|'),
  'uy',
);

const FRENCH_ELISION = /^(qu|jusqu|lorsqu|puisqu|quoiqu|[cdjlmnst])['’](?=[\p{L}])/iu;

export interface TokenizeOptions {
  /** Sépare les élisions françaises (`l'arbre` → `l'` + `arbre`). */
  splitFrenchElision?: boolean;
}

export function tokenize(text: string, options: TokenizeOptions = {}): Token[] {
  const tokens: Token[] = [];
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while (TOKEN_RE.lastIndex < text.length && (match = TOKEN_RE.exec(text)) !== null) {
    const groups = match.groups ?? {};
    const value = match[0];
    const start = match.index;
    const end = start + value.length;
    let kind: TokenKind = 'symbol';
    for (const key of ['url', 'email', 'mention', 'emoji', 'word', 'number', 'newline', 'space', 'punct'] as const) {
      if (groups[key] !== undefined) {
        kind = key;
        break;
      }
    }
    if (kind === 'word' && options.splitFrenchElision) {
      const elision = FRENCH_ELISION.exec(value);
      if (elision) {
        const prefixLength = elision[0].length;
        tokens.push({ kind: 'word', text: value.slice(0, prefixLength), start, end: start + prefixLength, elided: true });
        tokens.push({ kind: 'word', text: value.slice(prefixLength), start: start + prefixLength, end });
        continue;
      }
    }
    tokens.push({ kind, text: value, start, end });
  }
  return tokens;
}

/** Abréviations courantes après lesquelles un point ne termine pas la phrase. */
const ABBREVIATIONS = new Set([
  // français
  'm', 'mm', 'mme', 'mmes', 'mlle', 'mlles', 'dr', 'pr', 'me', 'st', 'ste', 'cf', 'p', 'pp', 'ex', 'env', 'etc', 'av', 'apr', 'bd', 'tél', 'tel', 'vol', 'chap', 'éd', 'fig', 'n°', 'no', 'janv', 'févr', 'oct', 'nov', 'déc', 'sept', 'ca', 'vs',
  // anglais
  'mr', 'mrs', 'ms', 'jr', 'sr', 'prof', 'inc', 'ltd', 'co', 'corp', 'dept', 'approx', 'e.g', 'i.e', 'u.s', 'jan', 'feb', 'mar', 'apr', 'aug', 'sep', 'dec', 'est', 'fig', 'no',
  // espagnol / allemand
  'sra', 'srta', 'ud', 'uds', 'pág', 'bzw', 'ca', 'evtl', 'ggf', 'usw', 'vgl', 'z', 'b', 'd', 'h', 'u', 'a', 's', 'nr', 'str',
]);

const CLOSING = new Set(['»', '"', '”', '’', "'", ')', ']', '}']);

function nextNonSpace(tokens: Token[], from: number): Token | undefined {
  for (let i = from; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.kind !== 'space') return t;
  }
  return undefined;
}

function startsUppercase(token: Token | undefined): boolean {
  if (!token) return true;
  const first = token.text.charAt(0);
  return first !== first.toLowerCase() || /^[«"“„¿¡(\p{N}]/u.test(first);
}

function isTerminal(tokens: Token[], i: number): boolean {
  const token = tokens[i]!;
  if (token.kind !== 'punct') return false;
  const value = token.text;
  if (value === '.') {
    const previous = tokens[i - 1];
    if (previous && previous.kind === 'word') {
      const lower = previous.text.toLowerCase();
      const isInitial = previous.text.length === 1 && previous.text !== previous.text.toLowerCase();
      // Abréviation à points internes : « i.e. », « e.g. », « p.ex. ».
      const dotted = previous.text.length <= 2 && tokens[i - 2]?.text === '.' && tokens[i - 3]?.kind === 'word' && tokens[i - 3]!.text.length <= 2;
      if (ABBREVIATIONS.has(lower) || isInitial || dotted) {
        // « etc. » peut finir une phrase si la suivante commence par une majuscule.
        return lower === 'etc' && startsUppercase(nextNonSpace(tokens, i + 1)) && nextNonSpace(tokens, i + 1) !== undefined;
      }
    }
    return true;
  }
  if (value === '…' || /^\.{2,}$/.test(value)) {
    return startsUppercase(nextNonSpace(tokens, i + 1));
  }
  return value === '!' || value === '?' || /^[!?]{2,}$/.test(value);
}

/** Découpe une liste de tokens (d'un paragraphe ou d'un texte complet) en phrases. */
export function splitSentences(tokens: Token[]): Sentence[] {
  const sentences: Sentence[] = [];
  let startIndex = 0;

  const close = (endExclusive: number) => {
    let first = startIndex;
    let last = endExclusive - 1;
    while (first <= last && (tokens[first]!.kind === 'space' || tokens[first]!.kind === 'newline')) first++;
    while (last >= first && (tokens[last]!.kind === 'space' || tokens[last]!.kind === 'newline')) last--;
    if (first <= last) {
      sentences.push({ start: tokens[first]!.start, end: tokens[last]!.end, tokenStart: first, tokenEnd: last + 1 });
    }
    startIndex = endExclusive;
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind === 'newline') {
      close(i);
      startIndex = i + 1;
      continue;
    }
    if (isTerminal(tokens, i)) {
      let j = i + 1;
      while (j < tokens.length && tokens[j]!.kind === 'punct' && CLOSING.has(tokens[j]!.text)) j++;
      const after = tokens[j];
      if (!after || after.kind === 'space' || after.kind === 'newline') {
        close(j);
      }
    }
  }
  close(tokens.length);
  return sentences;
}

/** Index de la phrase contenant l'offset donné (ou -1). */
export function sentenceAt(sentences: Sentence[], offset: number): number {
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i]!;
    if (offset >= s.start && offset < Math.max(s.end, s.start + 1)) return i;
  }
  return -1;
}

export interface Segment {
  /** Offset UTF-16 du segment dans le texte complet. */
  start: number;
  text: string;
}

/** Découpe le texte en paragraphes (lignes) en conservant leurs offsets - unité de cache. */
export function splitSegments(text: string): Segment[] {
  const segments: Segment[] = [];
  const re = /\r\n|\r|\n|\u2028|\u2029/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    segments.push({ start: last, text: text.slice(last, m.index) });
    last = m.index + m[0].length;
  }
  segments.push({ start: last, text: text.slice(last) });
  return segments;
}
