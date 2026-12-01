import { memo, useMemo, useState, type ReactNode } from 'react';
import { GROUP_LABELS, issueGroup, type IssueGroup, type Match } from '@relis/engine/client';
import { matchId } from './Editor.tsx';
import { IconCheck } from './Icons.tsx';
import { GROUP_STYLES, MatchCard } from './MatchCard.tsx';
import { fixableMatches } from '../lib/stats.ts';

interface Props {
  text: string;
  matches: Match[];
  activeId: string | null;
  checking: boolean;
  firstCheckPending: boolean;
  onSelect: (match: Match) => void;
  onApply: (match: Match, value: string) => void;
  onIgnore: (match: Match) => void;
  onAddWord: (match: Match) => void;
  onDisableRule: (match: Match) => void;
  filter: IssueGroup | 'all';
  onFilter: (group: IssueGroup | 'all') => void;
  /** Applique d'un coup les corrections sûres de la famille filtrée. */
  onFix: (matches: Match[]) => void;
  header: ReactNode;
}

const GROUPS: IssueGroup[] = ['spelling', 'grammar', 'punctuation', 'style'];

/** Cartes affichées d'un coup : au-delà, le rendu de milliers de cartes ralentissait chaque frappe. */
const PAGE = 100;

export const Sidebar = memo(function Sidebar({ text, matches, activeId, checking, firstCheckPending, onSelect, onApply, onIgnore, onAddWord, onDisableRule, filter, onFilter: setFilter, onFix, header }: Props) {
  const counts = useMemo(() => {
    const result: Record<IssueGroup, number> = { spelling: 0, grammar: 0, punctuation: 0, style: 0 };
    for (const m of matches) result[issueGroup(m)]++;
    return result;
  }, [matches]);
  const visible = useMemo(
    () => [...matches].sort((a, b) => a.offset - b.offset).filter((m) => filter === 'all' || issueGroup(m) === filter),
    [matches, filter],
  );
  const groupFixable = useMemo(() => (filter === 'all' ? [] : fixableMatches(visible)), [filter, visible]);
  const [limit, setLimit] = useState(PAGE);
  const shown = visible.length > limit ? visible.slice(0, limit) : visible;

  return (
    <aside className="card flex min-h-0 flex-col lg:sticky lg:top-[84px] lg:max-h-[calc(100vh-100px)]">
      {header}
      <div className="border-b border-line px-3 py-2.5">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filtrer les alertes">
          <FilterChip active={filter === 'all'} onClick={() => setFilter('all')} label="Toutes" count={matches.length} />
          {GROUPS.map((group) => (
            <FilterChip key={group} active={filter === group} onClick={() => setFilter(group)} label={GROUP_LABELS[group]} count={counts[group]} stroke={GROUP_STYLES[group].stroke} />
          ))}
        </div>
        {groupFixable.length > 0 && filter !== 'all' && (
          <button
            type="button"
            onClick={() => onFix(groupFixable)}
            className="mt-2 rounded-md px-2 py-1 text-[13px] font-semibold text-brand hover:bg-brand-soft"
          >
            Corriger les {groupFixable.length} alerte{groupFixable.length > 1 ? 's' : ''} sûre{groupFixable.length > 1 ? 's' : ''} ({GROUP_LABELS[filter].toLowerCase()})
          </button>
        )}
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {firstCheckPending && text.trim() !== '' && matches.length === 0 ? (
          <Skeletons />
        ) : !text.trim() ? (
          <EmptyState title="Prêt à relire" body="Écrivez ou collez un texte : les alertes apparaîtront ici au fil de la frappe." />
        ) : visible.length === 0 ? (
          matches.length === 0 && !checking ? (
            <EmptyState ok title="Aucune erreur détectée" body="Votre texte ne présente pas d’erreur pour les règles actives." />
          ) : checking && matches.length === 0 ? (
            <Skeletons />
          ) : (
            <EmptyState title="Rien dans cette catégorie" body="Choisissez un autre filtre pour voir les autres alertes." />
          )
        ) : (
          shown.map((m) => {
            const id = matchId(m);
            return (
              <div key={id}>
              <MatchCard
                key={id}
                match={m}
                text={text}
                active={id === activeId}
                onSelect={() => onSelect(m)}
                onApply={(value) => onApply(m, value)}
                onIgnore={() => onIgnore(m)}
                onAddWord={() => onAddWord(m)}
                onDisableRule={() => onDisableRule(m)}
              />
              </div>
            );
          })
        )}
        {visible.length > shown.length && (
          <button
            type="button"
            onClick={() => setLimit((n) => n + PAGE)}
            className="w-full rounded-lg px-3 py-2.5 text-[13px] font-semibold text-brand hover:bg-brand-soft"
          >
            Afficher {Math.min(PAGE, visible.length - shown.length)} alertes de plus ({visible.length - shown.length} restantes)
          </button>
        )}
      </div>
    </aside>
  );
});

function FilterChip({ active, onClick, label, count, stroke }: { active: boolean; onClick: () => void; label: string; count: number; stroke?: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex items-baseline gap-1.5 rounded-md px-2 py-1 text-[13px] font-medium transition-colors ${
        active ? 'bg-ink text-surface' : 'text-ink-soft hover:bg-canvas'
      }`}
    >
      <span className={active ? '' : stroke}>{label}</span>
      <span className={`tabular-nums ${active ? 'opacity-70' : 'text-faint'}`}>{count}</span>
    </button>
  );
}

function EmptyState({ title, body, ok = false }: { title: string; body: string; ok?: boolean }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {ok && <IconCheck size={26} strokeWidth={2.2} className="mb-3 text-ok" />}
      <p className="text-[14.5px] font-semibold text-ink">{title}</p>
      <p className="mt-1 max-w-[260px] text-[13px] leading-relaxed text-muted">{body}</p>
    </div>
  );
}

function Skeletons() {
  return (
    <div className="space-y-2.5" aria-label="Analyse en cours">
      {[0, 1, 2].map((i) => (
        <div key={i} className="animate-pulse rounded-lg px-3 py-3 motion-reduce:animate-none">
          <div className="h-3 w-1/2 rounded bg-line" />
          <div className="mt-3 h-3 w-5/6 rounded bg-canvas" />
          <div className="mt-3 h-7 w-24 rounded-lg bg-canvas" />
        </div>
      ))}
    </div>
  );
}
