import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { pickPassage, providerLabel, rephrase, RephraseError, TONES, wordDiff, type RephraseSettings, type Tone } from '../lib/rephrase.ts';
import { IconCheck, IconCopy, IconRefresh, IconSettings, IconSparkle, IconX } from './Icons.tsx';

interface Props {
  header: ReactNode;
  text: string;
  selection: { start: number; end: number };
  language: string;
  settings: RephraseSettings;
  onReplace: (start: number, end: number, value: string) => void;
  onOpenSettings: () => void;
  onToast: (message: string) => void;
}

type State =
  | { kind: 'idle' }
  | { kind: 'loading'; startedAt: number }
  | { kind: 'error'; message: string; hint?: string }
  | { kind: 'done'; variants: string[]; start: number; end: number; original: string };

function Elapsed({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(timer);
  }, []);
  return <span className="tabular-nums">{Math.floor((Date.now() - since) / 1000)} s</span>;
}

export function RephrasePanel({ header, text, selection, language, settings, onReplace, onOpenSettings, onToast }: Props) {
  const [tone, setTone] = useState<Tone>('fluide');
  const [whole, setWhole] = useState(false);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const abortRef = useRef<AbortController | null>(null);

  const range = useMemo(() => {
    if (whole) return text.trim() ? { start: 0, end: text.length } : null;
    return pickPassage(text, selection.start, selection.end);
  }, [whole, text, selection.start, selection.end]);
  const passage = range ? text.slice(range.start, range.end) : '';
  const tooLong = passage.length > 6000;

  useEffect(() => () => abortRef.current?.abort(), []);

  const run = async () => {
    if (!range || tooLong) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ kind: 'loading', startedAt: Date.now() });
    try {
      const variants = await rephrase(passage, tone, language, settings, controller.signal);
      if (controller.signal.aborted) return;
      setState({ kind: 'done', variants, start: range.start, end: range.end, original: passage });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof RephraseError) setState({ kind: 'error', message: error.message, hint: error.hint });
      else setState({ kind: 'error', message: 'La reformulation a échoué.', hint: error instanceof Error ? error.message : String(error) });
    }
  };

  const cancel = () => {
    abortRef.current?.abort();
    setState({ kind: 'idle' });
  };

  // Les propositions ne valent que tant que le passage d'origine est toujours à sa place.
  const stillThere = state.kind === 'done' && text.slice(state.start, state.end) === state.original;
  const local = settings.provider === 'ollama';

  return (
    <aside className="card flex min-h-0 flex-col lg:sticky lg:top-[84px] lg:max-h-[calc(100vh-100px)]">
      {header}
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-4">
        <div className="rounded-xl border border-line bg-canvas/60 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold tracking-[0.06em] text-faint uppercase">
              {whole ? 'Tout le texte' : selection.end > selection.start ? 'Sélection' : 'Phrase sous le curseur'}
            </span>
            <label className="flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-ink-soft select-none">
              <input type="checkbox" className="accent-[var(--color-brand)]" checked={whole} onChange={(e) => setWhole(e.target.checked)} />
              Tout le texte
            </label>
          </div>
          {range ? (
            <p className={`mt-2 line-clamp-4 font-[family-name:var(--font-editor)] text-[14.5px] leading-relaxed text-ink ${tooLong ? 'opacity-60' : ''}`}>{passage}</p>
          ) : (
            <p className="mt-2 text-[13px] leading-relaxed text-muted">Placez le curseur dans une phrase, ou sélectionnez un passage du texte.</p>
          )}
          {tooLong && <p className="mt-2 text-[12px] text-grammar">Passage trop long (plus de 6 000 caractères) : sélectionnez une partie du texte.</p>}
        </div>

        <div className="mt-4" role="radiogroup" aria-label="Ton de la reformulation">
          <p className="mb-2 text-[12.5px] font-semibold text-ink-soft">Ton</p>
          <div className="flex flex-wrap gap-1.5">
            {TONES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={tone === t.id}
                onClick={() => setTone(t.id)}
                className={`rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                  tone === t.id ? 'border-transparent bg-ink text-surface' : 'border-line bg-surface text-ink-soft hover:border-line-strong'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {state.kind === 'loading' ? (
          <button type="button" onClick={cancel} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-[14px] font-semibold text-ink-soft hover:border-line-strong">
            <IconX size={16} /> Annuler · <Elapsed since={state.startedAt} />
          </button>
        ) : (
          <button type="button" onClick={run} disabled={!range || tooLong} className="cta mt-4 flex w-full items-center justify-center gap-2.5 rounded-xl px-4 py-3 text-[14.5px] font-semibold text-white disabled:cursor-not-allowed">
            <IconSparkle size={18} /> {state.kind === 'done' ? 'Nouvelles propositions' : 'Reformuler'}
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSettings}
          className="mx-auto mt-2 flex max-w-full items-center gap-1.5 text-[11.5px] whitespace-nowrap text-faint hover:text-ink-soft"
          title={local ? 'Modèle local : rien ne quitte votre ordinateur. Cliquer pour changer de moteur.' : 'Le passage est envoyé à ce service. Cliquer pour changer de moteur.'}
        >
          <span className={`size-1.5 shrink-0 rounded-full ${local ? 'bg-ok' : 'bg-brand'}`} aria-hidden="true" />
          <span className="truncate">{providerLabel(settings)}</span>
          <span className="shrink-0">· {local ? 'privé' : 'en ligne'}</span>
          <IconSettings size={12} className="shrink-0" />
        </button>

        <div className="mt-4 space-y-2.5" aria-live="polite">
          {state.kind === 'loading' && (
            <>
              <p className="text-center text-[12px] text-muted">{local ? 'Le modèle local rédige… le premier appel le charge en mémoire.' : 'Claude rédige vos propositions…'}</p>
              {[0, 1, 2].map((i) => (
                <div key={i} className="shimmer rounded-xl border border-line p-4">
                  <div className="h-3 w-11/12 rounded bg-track" />
                  <div className="mt-2.5 h-3 w-4/5 rounded bg-track" />
                  <div className="mt-2.5 h-3 w-2/3 rounded bg-track" />
                </div>
              ))}
            </>
          )}

          {state.kind === 'error' && (
            <div className="rounded-xl border border-spelling/30 bg-spelling-soft p-4">
              <p className="text-[13.5px] font-semibold text-spelling">{state.message}</p>
              {state.hint && <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">{state.hint}</p>}
              <div className="mt-3 flex gap-3 text-[12.5px] font-semibold">
                <button type="button" onClick={run} className="inline-flex items-center gap-1.5 text-ink-soft hover:text-ink">
                  <IconRefresh size={14} /> Réessayer
                </button>
                <button type="button" onClick={onOpenSettings} className="inline-flex items-center gap-1.5 text-ink-soft hover:text-ink">
                  <IconSettings size={14} /> Réglages
                </button>
              </div>
            </div>
          )}

          {state.kind === 'done' &&
            state.variants.map((variant, i) => (
              <article key={`${i}-${variant}`} className="card-enter group rounded-xl border border-line bg-surface p-4 transition-shadow hover:border-line-strong hover:shadow-[var(--shadow-card)]" style={{ animationDelay: `${i * 60}ms` }}>
                <p className="font-[family-name:var(--font-editor)] text-[14.5px] leading-relaxed text-ink">
                  {wordDiff(state.original, variant).map((part, k) =>
                    part.added ? (
                      <mark key={k} className="rounded-[4px] bg-ok-soft px-0.5 text-ink [box-decoration-break:clone]">
                        {part.text}
                      </mark>
                    ) : (
                      <span key={k}>{part.text}</span>
                    ),
                  )}
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!stillThere}
                    onClick={() => {
                      onReplace(state.start, state.end, variant);
                      setState({ kind: 'idle' });
                      onToast('Passage remplacé · Ctrl+Z pour revenir');
                    }}
                    title={stillThere ? 'Remplacer le passage par cette version' : 'Le texte a changé depuis : relancez la reformulation'}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <IconCheck size={15} strokeWidth={2.2} /> Remplacer
                  </button>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard?.writeText(variant).then(() => onToast('Proposition copiée'), () => onToast('Copie impossible'))}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium text-muted hover:bg-canvas hover:text-ink"
                  >
                    <IconCopy size={14} /> Copier
                  </button>
                </div>
              </article>
            ))}

          {state.kind === 'idle' && range && (
            <p className="px-2 pt-2 text-center text-[12px] leading-relaxed text-faint">Trois propositions apparaîtront ici. Les mots modifiés sont surlignés en vert.</p>
          )}
        </div>
      </div>
    </aside>
  );
}
