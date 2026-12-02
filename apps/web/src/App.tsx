import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { applyMany, ignoreKey, matchedText, type IssueGroup, type Match } from '@relis/engine/client';
import { Editor, matchId, type EditorHandle } from './components/Editor.tsx';
import { Header } from './components/Header.tsx';
import { IconUndo } from './components/Icons.tsx';
import { Overview } from './components/Overview.tsx';
import { PanelTabs, type PanelTab } from './components/PanelTabs.tsx';
import { RephrasePanel } from './components/RephrasePanel.tsx';
import { StatsCard } from './components/StatsCard.tsx';
import { SettingsDialog } from './components/SettingsDialog.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { StatusBar } from './components/StatusBar.tsx';
import { CheckerService } from './lib/checker.ts';
import { SAMPLE_TEXT } from './lib/sample.ts';
import { loadDraft, loadSettings, saveDraft, saveSettings, type Settings } from './lib/settings.ts';
import { computeStats, qualityScore } from './lib/stats.ts';

const MAX_TEXT_LENGTH = 100_000;
import { useChecker } from './lib/useChecker.ts';
import { useTheme } from './lib/theme.ts';
import { IN_SIDEBAR, onHandoffText, takeHandoffText } from './lib/extension.ts';

interface Toast {
  message: string;
  action?: { label: string; run: () => void };
}

export function App() {
  const service = useMemo(() => new CheckerService(), []);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [text, setText] = useState<string>(() => (settings.saveDraft ? loadDraft() : null) ?? SAMPLE_TEXT);
  const [ignored, setIgnored] = useState<Set<string>>(() => new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToastState] = useState<Toast | null>(null);
  const setToast = useCallback((message: string | null, action?: Toast['action']) => setToastState(message ? { message, action } : null), []);
  const [filter, setFilter] = useState<IssueGroup | 'all'>('all');
  const [tab, setTab] = useState<PanelTab>('correct');
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [theme, toggleTheme] = useTheme();
  const textRef = useRef(text);
  textRef.current = text;
  const editorRef = useRef<EditorHandle>(null);
  const checker = useChecker(text, settings, service);
  const firstCheckDone = useRef(false);
  if (checker.status.kind === 'ready' || checker.status.kind === 'error') firstCheckDone.current = true;

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  // Texte envoyé depuis un champ de page par l'extension.
  useEffect(() => {
    const receive = (handoff: string) => {
      setText(handoff);
      setIgnored(new Set());
      setToast('Texte importé depuis la page');
    };
    void takeHandoffText().then((handoff) => {
      if (handoff !== null) receive(handoff);
    });
    return onHandoffText(receive);
  }, [setToast]);

  useEffect(() => {
    if (settings.saveDraft) saveDraft(text);
  }, [text, settings.saveDraft]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.action ? 7000 : 2600);
    return () => clearTimeout(timer);
  }, [toast, setToast]);

  const visibleMatches = useMemo(() => checker.matches.filter((m) => !ignored.has(ignoreKey(text, m))), [checker.matches, ignored, text]);
  // Tableau de bord, statistiques et panneau en rendu différé : la frappe dans le texte passe
  // d'abord, eux suivent dès que le navigateur respire (gros documents : des milliers d'alertes).
  const deferredText = useDeferredValue(text);
  const deferredMatches = useDeferredValue(visibleMatches);
  const stats = useMemo(() => computeStats(deferredText, checker.language?.code ?? null), [deferredText, checker.language]);
  const checking = checker.status.kind === 'checking';
  // Au-delà de la limite du moteur, rien n'est vérifié : surtout ne pas afficher « Tout est correct ».
  const tooLong = text.length > MAX_TEXT_LENGTH;
  const blocked = tooLong || checker.status.kind === 'error';
  const score = useMemo(() => (deferredText.trim() && !blocked ? qualityScore(deferredMatches, stats.words) : null), [deferredText, deferredMatches, stats.words, blocked]);

  const apply = useCallback((match: Match, value: string) => {
    editorRef.current?.replaceRange(match.offset, match.length, value);
    setActiveId(null);
  }, []);

  const ignore = useCallback(
    (match: Match) => {
      setIgnored((current) => new Set(current).add(ignoreKey(text, match)));
      setActiveId(null);
    },
    [text],
  );

  const addWord = useCallback(
    (match: Match) => {
      const word = matchedText(text, match).trim();
      if (!word) return;
      if (!settings.personalDictionary.some((w) => w.toLowerCase() === word.toLowerCase())) {
        updateSettings({ personalDictionary: [...settings.personalDictionary, word].sort((a, b) => a.localeCompare(b, 'fr')) });
      }
      setToast(`« ${word} » ajouté au dictionnaire personnel`);
    },
    [text, settings.personalDictionary, updateSettings, setToast],
  );

  const disableRule = useCallback(
    (match: Match) => {
      if (!settings.disabledRules.some((r) => r.id === match.rule.id)) {
        updateSettings({ disabledRules: [...settings.disabledRules, { id: match.rule.id, description: match.rule.description }] });
      }
      setToast(`Règle désactivée : ${match.rule.description}`);
    },
    [settings.disabledRules, updateSettings, setToast],
  );

  /** Applique la première suggestion de chaque alerte, en une étape (Ctrl+Z ou « Annuler »). */
  const fix = useCallback(
    (list: Match[]) => {
      if (list.length === 0) return;
      const before = textRef.current;
      const edits = list.map((m) => ({ offset: m.offset, length: m.length, value: m.replacements[0]!.value }));
      const after = applyMany(before, edits);
      editorRef.current?.replaceMany(edits);
      setActiveId(null);
      const n = list.length;
      setToast(`${n} correction${n > 1 ? 's' : ''} appliquée${n > 1 ? 's' : ''}`, {
        label: 'Annuler',
        run: () => {
          if (textRef.current !== after) return setToast('Le texte a changé depuis : utilisez Ctrl+Z');
          editorRef.current?.replaceRange(0, after.length, before);
          setToast('Corrections annulées');
        },
      });
    },
    [setToast],
  );

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setToast('Texte copié dans le presse-papiers');
    } catch {
      setToast('Copie impossible : sélectionnez le texte puis Ctrl+C');
    }
  }, [text, setToast]);

  const select = useCallback((match: Match) => {
    setActiveId(matchId(match));
    editorRef.current?.reveal(match);
  }, []);

  return (
    <div className={IN_SIDEBAR ? 'in-sidebar min-h-screen' : 'min-h-screen'}>
      <Header settings={settings} detected={checker.language} onChange={updateSettings} onOpenSettings={() => setSettingsOpen(true)} theme={theme} onToggleTheme={toggleTheme} />

      <main className="dashboard mx-auto grid max-w-[1520px] gap-5 px-4 py-5 sm:px-6 lg:py-7">
        <div className="flex min-w-0 flex-col gap-5 [grid-area:rail] xl:sticky xl:top-[84px] xl:self-start">
          <Overview
            matches={blocked ? [] : deferredMatches}
            words={stats.words}
            score={score}
            pending={checking || !firstCheckDone.current}
            blocked={tooLong ? `Texte trop long : ${text.length.toLocaleString('fr-FR')} caractères pour ${MAX_TEXT_LENGTH.toLocaleString('fr-FR')} au maximum. Vérifiez-le en plusieurs fois.` : checker.status.kind === 'error' ? 'Vérification impossible pour le moment (voir l’état du moteur en bas du texte).' : null}
            onFix={fix}
          >
            <StatsCard stats={stats} />
          </Overview>
        </div>

        <section className="card paper flex min-w-0 flex-col transition-colors [grid-area:editor]">
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 sm:px-8">
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-semibold tracking-tight text-ink">Votre texte</h1>
              <p className="text-[12.5px] text-muted">Cliquez sur un passage souligné pour voir la correction.</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setText(SAMPLE_TEXT);
                  setIgnored(new Set());
                }}
                className="inline-flex items-center rounded-md px-2.5 py-1.5 text-[12.5px] font-medium text-ink-soft hover:bg-canvas hover:text-ink"
                title="Remplacer par un texte d’exemple plein de fautes"
              >
                Exemple
              </button>
              <button
                type="button"
                onClick={() => {
                  setText('');
                  setIgnored(new Set());
                  editorRef.current?.focus();
                }}
                className="inline-flex items-center rounded-md px-2.5 py-1.5 text-[12.5px] font-medium text-ink-soft hover:bg-canvas hover:text-ink"
              >
                Effacer
              </button>
            </div>
          </div>

          <Editor
            ref={editorRef}
            text={text}
            onChange={setText}
            matches={visibleMatches}
            activeId={activeId}
            onActivate={setActiveId}
            onApply={apply}
            onIgnore={ignore}
            onAddWord={addWord}
            onDisableRule={disableRule}
            placeholder="Commencez à écrire ou collez votre texte ici…"
            onSelectionChange={(start, end) => setSelection({ start, end })}
          />

          {(tooLong || checker.incomplete) && (
            <p className="mx-5 mb-3 rounded-lg bg-grammar-soft px-3 py-2 text-[12.5px] text-grammar sm:mx-8">
              {tooLong
                ? `Texte trop long (${text.length.toLocaleString('fr-FR')} caractères, maximum ${MAX_TEXT_LENGTH.toLocaleString('fr-FR')}) : il n’est pas vérifié. Collez-le en plusieurs parties.`
                : checker.matches.length >= 2000
                  ? 'Plus de 2 000 alertes : seules les 2 000 premières sont affichées.'
                  : 'Dictionnaire indisponible pour cette langue : seules les règles de grammaire et de typographie sont appliquées.'}
            </p>
          )}

          <StatusBar
            text={text}
            status={checker.status}
            settings={settings}
            loadingDictionary={checker.loadingDictionary}
            onCopy={copy}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </section>

        <div className="min-w-0 [grid-area:alerts]">
          {tab === 'correct' ? (
            <Sidebar
              header={<PanelTabs tab={tab} onTab={setTab} alerts={deferredMatches.length} />}
              text={deferredText}
              matches={deferredMatches}
              activeId={activeId}
              checking={checking}
              firstCheckPending={!firstCheckDone.current}
              onSelect={select}
              onApply={apply}
              onIgnore={ignore}
              onAddWord={addWord}
              onDisableRule={disableRule}
              filter={filter}
              onFilter={setFilter}
              onFix={fix}
            />
          ) : (
            <RephrasePanel
              header={<PanelTabs tab={tab} onTab={setTab} alerts={deferredMatches.length} />}
              text={text}
              selection={selection}
              language={checker.language?.code ?? (settings.language === 'auto' ? 'fr' : settings.language)}
              settings={settings.rephrase}
              onReplace={(start, end, value) => editorRef.current?.replaceRange(start, end - start, value)}
              onOpenSettings={() => setSettingsOpen(true)}
              onToast={(message) => setToast(message)}
            />
          )}
        </div>
      </main>

      <footer className={`mx-auto max-w-[1520px] px-4 pb-8 text-[12px] text-muted sm:px-6${IN_SIDEBAR ? ' hidden' : ''}`}>
        Relis, moteur de règles libre compatible avec l’API <code className="font-mono">/v2/check</code>. Dictionnaires Hunspell (licences dans <code className="font-mono">dicts/</code>).
      </footer>

      <SettingsDialog open={settingsOpen} settings={settings} service={service} onChange={updateSettings} onClose={() => setSettingsOpen(false)} />

      {toast && (
        <div role="status" className="toast fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg py-2 pr-2 pl-4 text-[13.5px] font-medium shadow-[var(--shadow-pop)]">
          <span>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                const run = toast.action!.run;
                setToast(null);
                run();
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-3 py-1.5 text-[13px] font-semibold hover:bg-white/25"
            >
              <IconUndo size={15} /> {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
