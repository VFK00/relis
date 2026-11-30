import type { ReactNode } from 'react';
import { GROUP_LABELS, issueGroup, isSpellingMatch, type IssueGroup, type Match } from '@relis/engine/client';
import { IconBan, IconBook, IconEyeOff } from './Icons.tsx';

export const GROUP_STYLES: Record<IssueGroup, { dot: string; text: string; soft: string; border: string }> = {
  spelling: { dot: 'bg-spelling', text: 'text-spelling', soft: 'bg-spelling-soft', border: 'border-spelling' },
  grammar: { dot: 'bg-grammar', text: 'text-grammar', soft: 'bg-grammar-soft', border: 'border-grammar' },
  punctuation: { dot: 'bg-punctuation', text: 'text-punctuation', soft: 'bg-punctuation-soft', border: 'border-punctuation' },
  style: { dot: 'bg-style', text: 'text-style', soft: 'bg-style-soft', border: 'border-style' },
};

const INVISIBLE: Record<string, string> = {
  ' ': 'espace',
  ' ': 'espace insécable',
  ' ': 'espace fine insécable',
  '\t': 'tabulation',
};

/** Affiche une suggestion en rendant visibles les espaces spéciales (sans HTML injecté). */
export function VisibleText({ value }: { value: string }): ReactNode {
  if (value === '') return <span className="italic">supprimer</span>;
  if (value.trim() !== '' && !/[  ]/.test(value)) return value;
  const parts: ReactNode[] = [];
  let buffer = '';
  [...value].forEach((char, i) => {
    const label = INVISIBLE[char];
    if (label && (char !== ' ' || value.trim() === '' || value.startsWith(' ') || value.endsWith(' '))) {
      if (buffer) parts.push(buffer);
      buffer = '';
      parts.push(
        <span key={i} className="visible-ws mx-px" title={label}>
          {char === ' ' ? '␣' : '⍽'}
        </span>,
      );
    } else buffer += char;
  });
  if (buffer) parts.push(buffer);
  return parts;
}

interface Props {
  match: Match;
  text: string;
  active?: boolean;
  compact?: boolean;
  onSelect?: () => void;
  onApply: (value: string) => void;
  onIgnore: () => void;
  onAddWord?: () => void;
  onDisableRule: () => void;
}

export function MatchCard({ match, text, active = false, compact = false, onSelect, onApply, onIgnore, onAddWord, onDisableRule }: Props) {
  const group = issueGroup(match);
  const style = GROUP_STYLES[group];
  const original = text.slice(match.offset, match.offset + match.length);
  const title = match.shortMessage || match.rule.category.name || GROUP_LABELS[group];
  const spelling = isSpellingMatch(match);
  const ctx = match.context;
  const before = ctx.text.slice(Math.max(0, ctx.offset - 28), ctx.offset);
  const after = ctx.text.slice(ctx.offset + ctx.length, ctx.offset + ctx.length + 28);
  const replacements = match.replacements.slice(0, compact ? 4 : 5);

  return (
    <article
      className={`group relative rounded-[10px] border bg-surface transition-shadow ${
        active ? 'border-line-strong shadow-[var(--shadow-card)]' : 'border-line hover:border-line-strong'
      } ${compact ? 'border-0 p-0 hover:border-0' : 'p-4 pl-5'}`}
      onClick={onSelect}
      aria-current={active || undefined}
    >
      {!compact && <span className={`absolute top-4 bottom-4 left-0 w-[3px] rounded-r ${style.dot}`} aria-hidden="true" />}
      <header className="flex items-center justify-between gap-3">
        <h3 className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-ink">
          <span className={`size-2 shrink-0 rounded-full ${style.dot}`} aria-hidden="true" />
          <span className="truncate">{title}</span>
        </h3>
        <span className={`shrink-0 text-[11px] font-medium tracking-wide uppercase ${style.text}`}>{GROUP_LABELS[group]}</span>
      </header>

      {(active || compact) && <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">{match.message}</p>}

      {!compact && !active && original.trim() && (
        <p className="mt-1.5 truncate text-[13px] text-muted">
          <span className="text-faint">{before.length >= 28 ? '…' : ''}{before}</span>
          <span className={`rounded px-0.5 font-medium text-ink ${style.soft}`}>{original}</span>
          <span className="text-faint">{after}{after.length >= 28 ? '…' : ''}</span>
        </p>
      )}

      {replacements.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {replacements.map((r, i) => (
            <button
              key={`${r.value}-${i}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onApply(r.value);
              }}
              className="inline-flex max-w-full items-center rounded-lg bg-brand px-3 py-1.5 text-[13.5px] font-semibold text-white shadow-sm transition-colors hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <span className="truncate whitespace-pre">
                <VisibleText value={r.value} />
              </span>
            </button>
          ))}
        </div>
      )}

      {(active || compact) && (
        <footer className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-3 text-[12.5px] text-muted">
          <button type="button" className="inline-flex items-center gap-1.5 hover:text-ink" onClick={(e) => (e.stopPropagation(), onIgnore())}>
            <IconEyeOff size={15} /> Ignorer
          </button>
          {spelling && onAddWord && (
            <button type="button" className="inline-flex items-center gap-1.5 hover:text-ink" onClick={(e) => (e.stopPropagation(), onAddWord())}>
              <IconBook size={15} /> Ajouter au dictionnaire
            </button>
          )}
          {!spelling && (
            <button type="button" className="inline-flex items-center gap-1.5 hover:text-ink" onClick={(e) => (e.stopPropagation(), onDisableRule())} title={match.rule.description}>
              <IconBan size={15} /> Désactiver la règle
            </button>
          )}
        </footer>
      )}
    </article>
  );
}
