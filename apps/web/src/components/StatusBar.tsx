import type { EngineStatus } from '../lib/useChecker.ts';
import type { Settings } from '../lib/settings.ts';
import { IconChip, IconCopy, IconServer } from './Icons.tsx';

interface Props {
  text: string;
  status: EngineStatus;
  settings: Settings;
  loadingDictionary: string | null;
  onCopy: () => void;
  onOpenSettings: () => void;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function EnginePill({ status, settings, loadingDictionary, onClick }: { status: EngineStatus; settings: Settings; loadingDictionary: string | null; onClick: () => void }) {
  let tone = 'text-muted';
  let label = 'En attente';
  let detail = '';
  let Icon = settings.mode === 'local' ? IconChip : IconServer;
  if (loadingDictionary) {
    label = loadingDictionary === 'fr-lexicon' ? 'Chargement du lexique (fr)…' : `Chargement du dictionnaire (${loadingDictionary})…`;
    Icon = IconChip;
  } else if (status.kind === 'checking') {
    label = 'Analyse…';
  } else if (status.kind === 'ready' && status.via === 'api') {
    label = 'Serveur connecté';
    detail = hostOf(settings.apiUrl);
    Icon = IconServer;
  } else if (status.kind === 'ready' && status.fallback) {
    tone = 'text-grammar';
    label = 'Serveur injoignable, moteur local utilisé';
    Icon = IconChip;
  } else if (status.kind === 'ready') {
    label = 'Moteur local (navigateur)';
    Icon = IconChip;
  } else if (status.kind === 'error') {
    tone = 'text-spelling';
    label = 'Erreur du moteur';
    detail = status.message;
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={detail || label}
      className={`-mx-2 inline-flex max-w-full items-center gap-2 rounded-md px-2 py-1 text-[12.5px] ${tone} hover:bg-canvas hover:text-ink`}
    >
      <Icon size={14} className="shrink-0" />
      <span className="truncate">{label}</span>
      {detail && status.kind !== 'error' && <span className="hidden truncate opacity-70 sm:inline">· {detail}</span>}
      {status.kind === 'ready' && <span className="hidden opacity-60 md:inline">· {Math.round(status.durationMs)} ms</span>}
    </button>
  );
}

export function StatusBar({ text, status, settings, loadingDictionary, onCopy, onOpenSettings }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line px-5 py-3 sm:px-6">
      <div className="min-w-0 flex-1" aria-live="polite">
        <EnginePill status={status} settings={settings} loadingDictionary={loadingDictionary} onClick={onOpenSettings} />
      </div>
      <button
        type="button"
        onClick={onCopy}
        disabled={!text}
        className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3.5 py-2 text-[13.5px] font-semibold text-ink-soft transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        <IconCopy size={16} />
        Copier le texte
      </button>
    </div>
  );
}
