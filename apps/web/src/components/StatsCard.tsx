import { memo, type ReactNode } from 'react';
import { formatMinutes, readabilityLabel, type TextStats } from '../lib/stats.ts';
import { IconClock, IconMic } from './Icons.tsx';

function Stat({ label, value, icon }: { label: string; value: ReactNode; icon?: ReactNode }) {
  return (
    <div className="rounded-xl bg-canvas/70 px-3 py-2.5">
      <dt className="flex items-center gap-1.5 text-[11.5px] font-medium text-faint">
        {icon}
        {label}
      </dt>
      <dd className="mt-0.5 text-[17px] font-bold tracking-tight text-ink tabular-nums">{value}</dd>
    </div>
  );
}

export const StatsCard = memo(function StatsCard({ stats }: { stats: TextStats }) {
  const n = (v: number) => v.toLocaleString('fr-FR');
  const r = stats.readability;
  return (
    <section className="card px-5 py-4" aria-label="Statistiques du texte">
      <h2 className="text-[13px] font-semibold tracking-tight text-ink">Statistiques</h2>
      <dl className="mt-3 grid grid-cols-2 gap-2">
        <Stat label="Mots" value={n(stats.words)} />
        <Stat label="Caractères" value={n(stats.characters)} />
        <Stat label="Phrases" value={n(stats.sentences)} />
        <Stat label="Paragraphes" value={n(stats.paragraphs)} />
        <Stat label="Lecture" icon={<IconClock size={13} />} value={formatMinutes(stats.readingMinutes)} />
        <Stat label="À voix haute" icon={<IconMic size={13} />} value={formatMinutes(stats.speakingMinutes)} />
      </dl>

      <div className="mt-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[12.5px] font-semibold text-ink-soft">Lisibilité</span>
          <span className="text-[12.5px] text-muted">{r === null ? 'Texte trop court' : `${readabilityLabel(r)} · ${r}`}</span>
        </div>
        <div className="relative mt-2 h-2 rounded-full readability-scale" aria-hidden="true">
          {r !== null && (
            <span
              className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-surface bg-ink shadow-md transition-[left] duration-500 ease-out"
              style={{ left: `${Math.min(97, Math.max(3, r))}%` }}
            />
          )}
        </div>
        <div className="mt-1.5 flex justify-between text-[10.5px] text-faint">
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
    </section>
  );
});
