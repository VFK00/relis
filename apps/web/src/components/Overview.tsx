import { memo, useEffect, useRef, useState } from 'react';
import { GROUP_LABELS, issueGroup, type IssueGroup, type Match } from '@relis/engine/client';
import { fixableMatches, scoreLabel } from '../lib/stats.ts';
import { IconCheck } from './Icons.tsx';
import { GROUP_STYLES } from './MatchCard.tsx';

const GROUPS: IssueGroup[] = ['spelling', 'grammar', 'punctuation', 'style'];
const GROUP_HINTS: Record<IssueGroup, string> = {
  spelling: 'Mots mal orthographiés',
  grammar: 'Accords, conjugaisons, confusions',
  punctuation: 'Espaces, ponctuation, typographie',
  style: 'Répétitions, lourdeurs',
};

/** Fait glisser un nombre vers sa nouvelle valeur (respecte « réduire les animations »). */
function useCountUp(target: number, duration = 700): number {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setValue(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(origin + (target - origin) * eased);
      setValue(next);
      from.current = next;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return value;
}

const TONES = {
  ok: { ring: 'var(--color-ok)', text: 'text-ok' },
  good: { ring: 'var(--color-brand)', text: 'text-brand' },
  warn: { ring: 'var(--color-grammar)', text: 'text-grammar' },
  bad: { ring: 'var(--color-spelling)', text: 'text-spelling' },
};

function ScoreRing({ score, pending }: { score: number | null; pending: boolean }) {
  const shown = useCountUp(score ?? 0);
  const size = 96;
  const stroke = 7;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const label = score === null ? null : scoreLabel(score);
  const tone = TONES[label?.tone ?? 'good'];
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-track)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone.ring}
          strokeWidth={stroke}
          strokeLinecap="butt"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - (score ?? 0) / 100)}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className={`text-[28px] leading-none font-bold tracking-tight tabular-nums ${score === null ? 'text-faint' : 'text-ink'} ${pending ? 'opacity-50' : ''}`}>
            {score === null ? '-' : shown}
          </div>
          <div className="mt-1 text-[11.5px] text-muted">sur 100</div>
        </div>
      </div>
    </div>
  );
}

interface Props {
  matches: Match[];
  words: number;
  score: number | null;
  pending: boolean;
  /** Raison pour laquelle le texte n'est pas vérifié (trop long, moteur en erreur). */
  blocked?: string | null;
  filter: IssueGroup | 'all';
  onFilter: (group: IssueGroup | 'all') => void;
  onFix: (matches: Match[]) => void;
}

export const Overview = memo(function Overview({ matches, words, score, pending, blocked, filter, onFilter, onFix }: Props) {
  const label = score === null ? null : scoreLabel(score);
  const byGroup = Object.fromEntries(GROUPS.map((g) => [g, matches.filter((m) => issueGroup(m) === g)])) as Record<IssueGroup, Match[]>;
  const fixable = fixableMatches(matches);
  const toReview = matches.filter((m) => m.replacements.length > 0).length - fixable.length;
  const per100 = words ? (matches.length / words) * 100 : 0;

  return (
    <section className="card overflow-hidden" aria-label="Vue d’ensemble">
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-center gap-4">
          <ScoreRing score={score} pending={pending} />
          <div className="min-w-0">
            <p className={`text-[20px] leading-tight font-bold tracking-tight ${label ? TONES[label.tone].text : 'text-muted'}`}>
              {label ? label.title : blocked ? 'Non vérifié' : 'En attente'}
            </p>
            <p className="mt-1.5 text-[12.5px] leading-snug text-muted">
              {blocked
                ? blocked
                : score === null
                ? 'Écrivez quelques mots pour obtenir une note.'
                : matches.length === 0
                  ? 'Aucune alerte : votre texte est prêt.'
                  : `${matches.length} alerte${matches.length > 1 ? 's' : ''} · ${per100.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} pour 100 mots`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onFix(fixable)}
          disabled={fixable.length === 0}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-[14.5px] font-semibold text-white transition-colors hover:bg-brand-dark disabled:cursor-not-allowed disabled:bg-track disabled:text-muted"
        >
          {fixable.length === 0 && matches.length === 0 && score !== null && <IconCheck size={18} strokeWidth={2.4} />}
          {fixable.length === 0 ? (matches.length === 0 && score !== null ? 'Tout est correct' : blocked ? 'Texte non vérifié' : 'Rien à corriger automatiquement') : 'Tout corriger'}
          {fixable.length > 0 && <span className="tabular-nums opacity-80">({fixable.length})</span>}
        </button>
        {(fixable.length > 0 || toReview > 0) && (
          <p className="mt-2 text-center text-[12px] leading-snug text-muted">
            {fixable.length > 0 ? 'Seulement les corrections sûres. Annulable.' : 'Aucune correction sûre à appliquer d’un coup.'}
            {toReview > 0 && (
              <>
                <br />
                {toReview} alerte{toReview > 1 ? 's' : ''} à vérifier une par une.
              </>
            )}
          </p>
        )}
      </div>

      <ul className="border-t border-line px-2 py-2">
        {GROUPS.map((group) => {
          const list = byGroup[group];
          const groupFixable = fixableMatches(list);
          const style = GROUP_STYLES[group];
          const active = filter === group;
          return (
            <li key={group}>
              <div
                className={`group/row flex items-center gap-3 rounded-lg px-3 py-2 transition-colors ${active ? 'bg-canvas' : 'hover:bg-canvas/70'}`}
              >
                <button
                  type="button"
                  onClick={() => onFilter(active ? 'all' : group)}
                  aria-pressed={active}
                  className="flex min-w-0 flex-1 items-baseline gap-3 text-left"
                  title={`${GROUP_HINTS[group]}. ${active ? 'Cliquer pour tout afficher.' : 'Cliquer pour filtrer.'}`}
                >
                  <span className="min-w-0 flex-1 py-0.5 text-[14px] font-medium text-ink">
                    <span className={list.length ? style.stroke : ''}>{GROUP_LABELS[group]}</span>
                  </span>
                  <span className={`w-8 shrink-0 text-right text-[15px] font-semibold tabular-nums ${list.length ? 'text-ink' : 'text-faint'}`}>{list.length}</span>
                </button>
                {groupFixable.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onFix(groupFixable)}
                    className={`shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] font-semibold text-ink-soft opacity-100 transition hover:border-line-strong hover:text-ink lg:opacity-0 lg:group-hover/row:opacity-100 lg:focus-visible:opacity-100 ${active ? 'lg:opacity-100' : ''}`}
                    title={`Corriger les ${groupFixable.length} alertes « ${GROUP_LABELS[group]} »`}
                  >
                    Corriger
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
});
