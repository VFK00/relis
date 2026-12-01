import { memo, type ReactNode } from 'react';
import { formatMinutes, readabilityLabel, type TextStats } from '../lib/stats.ts';

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-line py-1.5">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="text-[14px] font-semibold text-ink tabular-nums">{value}</dd>
    </div>
  );
}

/** Statistiques du texte : une ligne de résumé, le détail se déplie. */
export const StatsCard = memo(function StatsCard({ stats }: { stats: TextStats }) {
  const n = (v: number) => v.toLocaleString('fr-FR');
  const r = stats.readability;
  const summary =
    stats.words === 0
      ? 'Statistiques du texte'
      : `${n(stats.words)} mot${stats.words > 1 ? 's' : ''} · lecture ${formatMinutes(stats.readingMinutes)}${r === null ? '' : ` · texte ${readabilityLabel(r).toLowerCase()}`}`;
  return (
    <details className="group border-t border-line">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-5 py-3 text-[13px] text-ink-soft hover:text-ink [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 truncate">{summary}</span>
        <svg className="shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <div className="px-5 pb-4">
        <dl className="grid grid-cols-2 gap-x-5">
          <Stat label="Mots" value={n(stats.words)} />
          <Stat label="Caractères" value={n(stats.characters)} />
          <Stat label="Phrases" value={n(stats.sentences)} />
          <Stat label="Paragraphes" value={n(stats.paragraphs)} />
          <Stat label="Lecture" value={formatMinutes(stats.readingMinutes)} />
          <Stat label="À voix haute" value={formatMinutes(stats.speakingMinutes)} />
        </dl>

        <div className="mt-4">
          <div className="flex items-baseline justify-between">
            <span className="text-[12.5px] font-semibold text-ink-soft">Lisibilité</span>
            <span className="text-[12.5px] text-muted">{r === null ? 'Texte trop court' : `${readabilityLabel(r)} · ${r}`}</span>
          </div>
          <div className="relative mt-2 h-1.5 rounded-full bg-track" aria-hidden="true">
            {r !== null && (
              <span
                className="absolute top-1/2 h-3.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-ink transition-[left] duration-500 ease-out motion-reduce:transition-none"
                style={{ left: `${Math.min(97, Math.max(3, r))}%` }}
              />
            )}
          </div>
          <div className="mt-1.5 flex justify-between text-[11.5px] text-muted">
            <span>Difficile</span>
            <span>Facile</span>
          </div>
        </div>

        <p className="mt-3 text-[12px] leading-relaxed text-muted">
          {stats.sentences === 0
            ? 'Les statistiques apparaissent dès les premières phrases.'
            : `${stats.avgSentenceLength.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mots par phrase en moyenne${
                stats.longSentences ? ` · ${stats.longSentences} phrase${stats.longSentences > 1 ? 's' : ''} de plus de 30 mots` : ''
              }.`}
        </p>
      </div>
    </details>
  );
});
