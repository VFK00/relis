import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CheckerService } from '../lib/checker.ts';
import type { EngineMode, Settings } from '../lib/settings.ts';
import { IconX } from './Icons.tsx';
import { CLAUDE_MODELS, DEFAULT_REPHRASE, listOllamaModels, type RephraseProvider, type RephraseSettings } from '../lib/rephrase.ts';

const PROVIDERS: Array<{ value: RephraseProvider; title: string; body: string }> = [
  { value: 'ollama', title: 'Local (Ollama)', body: 'Gratuit, rien ne quitte votre ordinateur. Plus lent.' },
  { value: 'claude', title: 'Claude', body: 'Meilleure qualité. Payant à l’usage, clé API Anthropic.' },
  { value: 'openai', title: 'Autre API', body: 'Toute API compatible OpenAI (LM Studio, vLLM…).' },
];

function RephraseSection({ value, onChange }: { value: RephraseSettings; onChange: (patch: Partial<RephraseSettings>) => void }) {
  const [models, setModels] = useState<string[] | null>(null);
  useEffect(() => {
    if (value.provider !== 'ollama') return;
    const controller = new AbortController();
    setModels(null);
    void listOllamaModels(value.ollamaUrl, controller.signal).then((list) => !controller.signal.aborted && setModels(list));
    return () => controller.abort();
  }, [value.provider, value.ollamaUrl]);

  return (
    <>
      <div className="grid gap-2 sm:grid-cols-3">
        {PROVIDERS.map((p) => (
          <label key={p.value} className={`cursor-pointer rounded-xl border p-3 transition-colors ${value.provider === p.value ? 'border-brand bg-brand-soft' : 'border-line hover:border-line-strong'}`}>
            <input type="radio" name="rephrase-provider" value={p.value} checked={value.provider === p.value} onChange={() => onChange({ provider: p.value })} className="sr-only" />
            <span className="block text-[13.5px] font-semibold text-ink">{p.title}</span>
            <span className="mt-1 block text-[12px] leading-snug text-muted">{p.body}</span>
          </label>
        ))}
      </div>

      {value.provider === 'ollama' && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-[12.5px] font-medium text-ink-soft">Adresse d’Ollama</span>
            <input className={inputClass} value={value.ollamaUrl} onChange={(e) => onChange({ ollamaUrl: e.target.value })} placeholder={DEFAULT_REPHRASE.ollamaUrl} spellCheck={false} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[12.5px] font-medium text-ink-soft">Modèle</span>
            {models && models.length > 0 ? (
              <select className={inputClass} value={models.includes(value.ollamaModel) ? value.ollamaModel : ''} onChange={(e) => onChange({ ollamaModel: e.target.value })}>
                {!models.includes(value.ollamaModel) && <option value="">{value.ollamaModel} (non installé)</option>}
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : (
              <input className={inputClass} value={value.ollamaModel} onChange={(e) => onChange({ ollamaModel: e.target.value })} spellCheck={false} />
            )}
          </label>
          <p className={`text-[12.5px] leading-relaxed sm:col-span-2 ${models === null ? 'text-muted' : models.length ? 'text-ok' : 'text-grammar'}`} role="status">
            {models === null && 'Recherche d’Ollama…'}
            {models !== null && models.length > 0 && `Ollama connecté : ${models.length} modèle${models.length > 1 ? 's' : ''} installé${models.length > 1 ? 's' : ''}.`}
            {models !== null && models.length === 0 && (
              <>
                Ollama ne répond pas. Installez-le depuis ollama.com, puis dans un terminal :{' '}
                <code className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[12px] text-ink">ollama pull {DEFAULT_REPHRASE.ollamaModel}</code>
              </>
            )}
          </p>
        </div>
      )}

      {value.provider === 'claude' && (
        <div className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-[12.5px] font-medium text-ink-soft">Clé API Anthropic</span>
              <input className={inputClass} type="password" value={value.claudeKey} onChange={(e) => onChange({ claudeKey: e.target.value })} placeholder="sk-ant-…" autoComplete="off" spellCheck={false} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[12.5px] font-medium text-ink-soft">Modèle</span>
              <select className={inputClass} value={value.claudeModel} onChange={(e) => onChange({ claudeModel: e.target.value })}>
                {CLAUDE_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="text-[12px] leading-relaxed text-muted">
            Clé à créer sur platform.claude.com. Elle reste dans ce navigateur et n’est envoyée qu’à Anthropic. Le passage à reformuler est envoyé à Anthropic à chaque demande.
          </p>
        </div>
      )}

      {value.provider === 'openai' && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-[12.5px] font-medium text-ink-soft">Adresse de l’API (jusqu’à /v1)</span>
            <input className={inputClass} value={value.openaiUrl} onChange={(e) => onChange({ openaiUrl: e.target.value })} placeholder="http://localhost:1234/v1" spellCheck={false} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[12.5px] font-medium text-ink-soft">Modèle</span>
            <input className={inputClass} value={value.openaiModel} onChange={(e) => onChange({ openaiModel: e.target.value })} spellCheck={false} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[12.5px] font-medium text-ink-soft">Clé (facultative)</span>
            <input className={inputClass} type="password" value={value.openaiKey} onChange={(e) => onChange({ openaiKey: e.target.value })} autoComplete="off" />
          </label>
        </div>
      )}
    </>
  );
}

interface Props {
  open: boolean;
  settings: Settings;
  service: CheckerService;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
}

const MODES: Array<{ value: EngineMode; title: string; body: string }> = [
  { value: 'auto', title: 'Automatique', body: 'Utilise le serveur s’il répond, sinon le moteur intégré au navigateur.' },
  { value: 'api', title: 'Serveur uniquement', body: 'Toujours le serveur /v2/check (le vôtre ou une API compatible).' },
  { value: 'local', title: 'Moteur local', body: 'Analyse dans le navigateur : rien ne quitte votre ordinateur.' },
];

function Section({ title, children, hint }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-t border-line px-6 py-5 first:border-t-0">
      <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
      {hint && <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

const inputClass =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-[14px] text-ink placeholder:text-faint focus:border-brand focus:ring-2 focus:ring-brand/15 focus:outline-none';

export function SettingsDialog({ open, settings, service, onChange, onClose }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [apiUrl, setApiUrl] = useState(settings.apiUrl);
  const [test, setTest] = useState<{ state: 'idle' | 'testing' } | { state: 'ok'; languages: number } | { state: 'error'; message: string }>({ state: 'idle' });
  const [newWord, setNewWord] = useState('');

  useEffect(() => {
    if (!open) return;
    setApiUrl(settings.apiUrl);
    setTest({ state: 'idle' });
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    panelRef.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const commitUrl = () => {
    const value = apiUrl.trim();
    if (value && value !== settings.apiUrl) {
      service.resetApi();
      onChange({ apiUrl: value });
    }
  };

  const addWord = () => {
    const word = newWord.trim();
    if (!word || /\s/.test(word)) return;
    if (!settings.personalDictionary.some((w) => w.toLowerCase() === word.toLowerCase())) {
      onChange({ personalDictionary: [...settings.personalDictionary, word].sort((a, b) => a.localeCompare(b, 'fr')) });
    }
    setNewWord('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        className="flex max-h-[92vh] w-full max-w-[600px] animate-fade-in flex-col overflow-hidden rounded-t-2xl bg-surface shadow-[var(--shadow-pop)] outline-none sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 id="settings-title" className="text-[17px] font-semibold text-ink">
            Réglages
          </h2>
          <button type="button" onClick={onClose} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink" aria-label="Fermer">
            <IconX size={18} />
          </button>
        </div>

        <div className="scrollbar-thin overflow-y-auto">
          <Section title="Moteur d’analyse">
            <div className="grid gap-2 sm:grid-cols-3">
              {MODES.map((mode) => (
                <label
                  key={mode.value}
                  className={`cursor-pointer rounded-xl border p-3 transition-colors ${settings.mode === mode.value ? 'border-brand bg-brand-soft' : 'border-line hover:border-line-strong'}`}
                >
                  <input type="radio" name="mode" value={mode.value} checked={settings.mode === mode.value} onChange={() => onChange({ mode: mode.value })} className="sr-only" />
                  <span className="block text-[13.5px] font-semibold text-ink">{mode.title}</span>
                  <span className="mt-1 block text-[12px] leading-snug text-muted">{mode.body}</span>
                </label>
              ))}
            </div>
            {settings.mode !== 'local' && (
              <div className="mt-4 space-y-3">
                <label className="block">
                  <span className="mb-1.5 block text-[12.5px] font-medium text-ink-soft">Adresse du serveur</span>
                  <div className="flex gap-2">
                    <input className={inputClass} value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} onBlur={commitUrl} placeholder="http://localhost:8010" spellCheck={false} />
                    <button
                      type="button"
                      onClick={async () => {
                        commitUrl();
                        setTest({ state: 'testing' });
                        const result = await service.testConnection(apiUrl.trim());
                        setTest(result.ok ? { state: 'ok', languages: result.languages } : { state: 'error', message: result.message });
                      }}
                      className="h-10 shrink-0 rounded-lg border border-line px-3 text-[13px] font-semibold text-ink-soft hover:border-line-strong hover:text-ink"
                    >
                      Tester
                    </button>
                  </div>
                </label>
                {test.state !== 'idle' && (
                  <p className={`text-[12.5px] ${test.state === 'ok' ? 'text-ok' : test.state === 'error' ? 'text-spelling' : 'text-muted'}`} role="status">
                    {test.state === 'testing' && 'Connexion…'}
                    {test.state === 'ok' && `Connecté : ${test.languages} langues disponibles.`}
                    {test.state === 'error' && `Injoignable : ${test.message}`}
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1.5 block text-[12.5px] font-medium text-ink-soft">Identifiant (facultatif)</span>
                    <input className={inputClass} value={settings.username} onChange={(e) => onChange({ username: e.target.value })} autoComplete="off" spellCheck={false} />
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-[12.5px] font-medium text-ink-soft">Clé API (facultative)</span>
                    <input className={inputClass} type="password" value={settings.apiKey} onChange={(e) => onChange({ apiKey: e.target.value })} autoComplete="off" />
                  </label>
                </div>
              </div>
            )}
          </Section>

          <Section title="Reformulation (IA)" hint="Moteur de l’onglet « Reformuler ». Par défaut, un modèle local : vos textes restent sur votre ordinateur.">
            <RephraseSection value={settings.rephrase} onChange={(patch) => onChange({ rephrase: { ...settings.rephrase, ...patch } })} />
          </Section>

          <Section title="Dictionnaire personnel" hint="Ces mots ne seront jamais signalés comme fautes. Ils restent dans ce navigateur.">
            <div className="flex gap-2">
              <input
                className={inputClass}
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addWord()}
                placeholder="Ajouter un mot…"
                aria-label="Mot à ajouter au dictionnaire personnel"
                spellCheck={false}
              />
              <button type="button" onClick={addWord} className="h-10 shrink-0 rounded-lg bg-brand px-4 text-[13px] font-semibold text-white hover:bg-brand-dark">
                Ajouter
              </button>
            </div>
            {settings.personalDictionary.length > 0 ? (
              <ul className="mt-3 flex flex-wrap gap-2">
                {settings.personalDictionary.map((word) => (
                  <li key={word} className="inline-flex items-center gap-1 rounded-full bg-canvas py-1 pr-1 pl-3 text-[13px] text-ink-soft">
                    {word}
                    <button
                      type="button"
                      onClick={() => onChange({ personalDictionary: settings.personalDictionary.filter((w) => w !== word) })}
                      className="grid size-5 place-items-center rounded-full text-muted hover:bg-line hover:text-ink"
                      aria-label={`Retirer ${word}`}
                    >
                      <IconX size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[12.5px] text-faint">Aucun mot pour l’instant.</p>
            )}
          </Section>

          <Section title="Règles désactivées">
            {settings.disabledRules.length > 0 ? (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {settings.disabledRules.map((rule) => (
                  <li key={rule.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] text-ink">{rule.description}</span>
                      <span className="block font-mono text-[11px] text-faint">{rule.id}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onChange({ disabledRules: settings.disabledRules.filter((r) => r.id !== rule.id) })}
                      className="shrink-0 rounded-lg border border-line px-2.5 py-1 text-[12.5px] font-semibold text-ink-soft hover:border-line-strong hover:text-ink"
                    >
                      Réactiver
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12.5px] text-faint">Toutes les règles sont actives.</p>
            )}
          </Section>

          <Section title="Confidentialité" hint="Le serveur Relis n’enregistre pas les textes analysés et ne journalise que des durées et des longueurs.">
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-brand)]" checked={settings.saveDraft} onChange={(e) => onChange({ saveDraft: e.target.checked })} />
              <span className="text-[13.5px] text-ink-soft">Conserver mon brouillon dans ce navigateur (désactivé par défaut).</span>
            </label>
          </Section>
        </div>
      </div>
    </div>
  );
}
