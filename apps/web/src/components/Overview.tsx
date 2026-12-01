import { memo, type ReactNode } from 'react';
import type { Match } from '@relis/engine/client';
import { fixableMatches, scoreLabel } from '../lib/stats.ts';
import { IconCheck } from './Icons.tsx';

const TONES = { ok: 'text-ok', good: 'text-brand', warn: 'text-grammar', bad: 'text-spelling' };

interface Props {
  matches: Match[];
  words: number;
  score: number | null;
  pending: boolean;
  /** Raison pour laquelle le texte n'est pas vérifié (trop long, moteur en erreur). */
  blocked?: string | null;
  onFix: (matches: Match[]) => void;
  /** Statistiques du texte, repliées sous le verdict. */
  children?: ReactNode;
}

/** Verdict, note et « Tout corriger » : ce qu'on regarde avant de relire alerte par alerte. */
export const Overview = memo(function Overview({ matches, words, score, pending, blocked, onFix, children }: Props) {
  const label = score === null ? null : scoreLabel(score);
  const fixable = fixableMatches(matches);
  const toReview = matches.filter((m) => m.replacements.length > 0).length - fixable.length;
  const per100 = words ? (matches.length / words) * 100 : 0;

  return (
    <section className="card" aria-label="Vue d’ensemble">
      <div className="px-5 pt-4 pb-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className={`text-[20px] leading-tight font-bold tracking-tight ${label ? TONES[label.tone] : 'text-muted'}`}>
            {label ? label.title : blocked ? 'Non vérifié' : 'En attente'}
          </p>
          {score !== null && (
            <p className={`shrink-0 text-[13px] text-muted tabular-nums ${pending ? 'opacity-50' : ''}`} title="Note de relecture : 100 quand il ne reste aucune alerte">
              <span className="text-[20px] font-bold text-ink">{score}</span> / 100
            </p>
          )}
        </div>
        <p className="mt-1 text-[12.5px] leading-snug text-muted">
          {blocked
            ? blocked
            : score === null
              ? 'Écrivez quelques mots pour obtenir une note.'
              : matches.length === 0
                ? 'Aucune alerte : votre texte est prêt.'
                : `${matches.length} alerte${matches.length > 1 ? 's' : ''}, soit ${per100.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} pour 100 mots.`}
        </p>

        <button
          type="button"
          onClick={() => onFix(fixable)}
          disabled={fixable.length === 0}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-[14.5px] font-semibold text-white transition-colors hover:bg-brand-dark disabled:cursor-not-allowed disabled:bg-track disabled:text-muted"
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
      {children}
    </section>
  );
});
