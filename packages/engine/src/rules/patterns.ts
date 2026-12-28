import type { BaseLanguage } from '../languages.ts';
import type { Token } from '../text/tokenize.ts';
import { adjacentWithSpace, lower, preserveCase, t, WB_END, WB_START, type Rule, type RuleContext, type RuleHit } from './types.ts';
import type { CategoryId, IssueType } from '../types.ts';

type Messages = Partial<Record<BaseLanguage, string>> & { en: string };

/** Harmonise l'apostrophe des suggestions avec celle majoritairement employée dans le texte. */
function withApostrophe(value: string, apostrophe: "'" | '’'): string {
  return apostrophe === '’' ? value.replace(/'/g, '’') : value.replace(/’/g, "'");
}

const ELIDABLE = /(?:^|\s)(?:que|de|le|je|me|te|se|ne|ce|jusque|lorsque|puisque|quoique|presque)$/i;

/**
 * Le passage remplacé finit par une forme élidée (« qu' », « d' ») collée au mot suivant :
 * le remplacement doit l'être aussi (« bien que » → « bien qu' »), sinon il reçoit une espace
 * (« concernant » → « concernant ») ; sans cela on obtiendrait « bien queil ».
 */
function fitElision(original: string, replacement: string, next: string | undefined): string {
  if (!/['’]$/.test(original) || !next || !/\p{L}/u.test(next)) return replacement;
  if (/['’\s]$/.test(replacement)) return replacement;
  if (ELIDABLE.test(replacement)) return `${replacement.slice(0, -1)}'`;
  return `${replacement} `;
}

/**
 * Règle « séquence de mots » : chaque position est un ensemble de formes acceptées (minuscules).
 * Les tokens doivent se suivre, séparés uniquement par des espaces.
 */
export interface WordPattern {
  subId: string;
  words: ReadonlyArray<ReadonlySet<string>>;
  /** Positions [début, fin] (incluses) remplacées. */
  replace: [number, number];
  replacements: string[];
  message: Messages;
  short: Messages;
  safe?: boolean;
  /** false : jamais de « Tout corriger » (sens ambigu). */
  confident?: boolean;
  /** Condition supplémentaire sur le contexte (tokens précédant/suivant la séquence). */
  when?: (ctx: RuleContext, matched: Token[], before: Token | undefined, after: Token | undefined) => boolean;
}

export const words = (...forms: string[]): ReadonlySet<string> => new Set(forms.map((f) => f.toLowerCase()));

export function wordPatternRule(options: {
  id: string;
  description: Messages;
  category: CategoryId;
  issueType: IssueType;
  languages: readonly BaseLanguage[];
  patterns: WordPattern[];
  picky?: boolean;
}): Rule {
  return {
    id: options.id,
    description: options.description,
    category: options.category,
    issueType: options.issueType,
    languages: options.languages,
    picky: options.picky,
    check(ctx) {
      const hits: RuleHit[] = [];
      const tokens = ctx.significant;
      for (let i = 0; i < tokens.length; i++) {
        for (const pattern of options.patterns) {
          const length = pattern.words.length;
          if (i + length > tokens.length) continue;
          let ok = true;
          for (let k = 0; k < length; k++) {
            const token = tokens[i + k]!;
            if (token.kind !== 'word' || !pattern.words[k]!.has(lower(token))) {
              ok = false;
              break;
            }
            if (k > 0) {
              const previous = tokens[i + k - 1]!;
              // Un préfixe élidé est collé au mot suivant (« l'arbre ») : pas d'espace attendue.
              if (!(previous.elided && previous.end === token.start) && !adjacentWithSpace(ctx, previous, token)) {
                ok = false;
                break;
              }
            }
          }
          if (!ok) continue;
          const matched = tokens.slice(i, i + length);
          if (pattern.when && !pattern.when(ctx, matched, tokens[i - 1], tokens[i + length])) continue;
          const first = matched[pattern.replace[0]]!;
          const last = matched[pattern.replace[1]]!;
          const original = ctx.text.slice(first.start, last.end);
          hits.push({
            offset: first.start,
            length: last.end - first.start,
            message: t(pattern.message, ctx.base, { m: original }),
            shortMessage: t(pattern.short, ctx.base),
            replacements: pattern.replacements.map((r) => withApostrophe(fitElision(original, preserveCase(original, r), ctx.text[last.end]), ctx.apostrophe)),
            subId: pattern.subId,
            safe: pattern.safe,
            ...(pattern.confident === false ? { confident: false } : {}),
          });
        }
      }
      return hits;
    },
  };
}

/** Règle à base d'expressions régulières (pléonasmes, traits d'union…). */
export interface RegexPattern {
  subId: string;
  /** Source sans bornes : les bornes de mot Unicode sont ajoutées automatiquement. */
  source: string;
  /** Remplacements ; `$1`, `$2`… renvoient aux groupes capturés. */
  replacements: string[];
  message: Messages;
  short: Messages;
  safe?: boolean;
  /** false : jamais de « Tout corriger ». */
  confident?: boolean;
  caseSensitive?: boolean;
}

export function regexRule(options: {
  id: string;
  description: Messages;
  category: CategoryId;
  issueType: IssueType;
  languages: readonly BaseLanguage[];
  patterns: RegexPattern[];
  picky?: boolean;
}): Rule {
  const compiled = options.patterns.map((p) => ({
    pattern: p,
    re: new RegExp(`${WB_START}(?:${p.source})${WB_END}`, p.caseSensitive ? 'gu' : 'giu'),
  }));
  return {
    id: options.id,
    description: options.description,
    category: options.category,
    issueType: options.issueType,
    languages: options.languages,
    picky: options.picky,
    check(ctx) {
      const hits: RuleHit[] = [];
      for (const { pattern, re } of compiled) {
        re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(ctx.text)) !== null) {
          if (m[0].length === 0) {
            re.lastIndex++;
            continue;
          }
          const groups = m;
          const original = m[0];
          hits.push({
            offset: m.index,
            length: original.length,
            message: t(pattern.message, ctx.base, { m: original }),
            shortMessage: t(pattern.short, ctx.base),
            replacements: pattern.replacements.map((r) => {
              const expanded = r.replace(/\$(\d)/g, (_, n: string) => groups[Number(n)] ?? '');
              return withApostrophe(fitElision(original, preserveCase(original, expanded), ctx.text[m!.index + original.length]), ctx.apostrophe);
            }),
            subId: pattern.subId,
            safe: pattern.safe,
            ...(pattern.confident === false ? { confident: false } : {}),
          });
        }
      }
      return hits;
    },
  };
}
