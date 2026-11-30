import { UI_LANGUAGES } from '@relis/engine/client';
import type { CheckResponse } from '@relis/engine/client';
import type { Settings } from '../lib/settings.ts';
import { IconMoon, IconSettings, IconSun, Logo } from './Icons.tsx';
import type { Theme } from '../lib/theme.ts';

interface Props {
  settings: Settings;
  detected: CheckResponse['language'] | null;
  onChange: (patch: Partial<Settings>) => void;
  onOpenSettings: () => void;
  theme: Theme;
  onToggleTheme: () => void;
}

const LANGUAGE_NAMES: Record<string, string> = {
  'fr-FR': 'Français (France)', fr: 'Français', 'fr-BE': 'Français (Belgique)', 'fr-CH': 'Français (Suisse)', 'fr-CA': 'Français (Canada)',
  'en-US': 'Anglais (US)', en: 'Anglais', 'en-GB': 'Anglais (GB)', 'en-CA': 'Anglais (Canada)', 'en-AU': 'Anglais (Australie)',
  es: 'Espagnol', 'es-ES': 'Espagnol', 'de-DE': 'Allemand', de: 'Allemand', 'de-AT': 'Allemand (Autriche)', 'de-CH': 'Allemand (Suisse)',
};

export function Header({ settings, detected, onChange, onOpenSettings, theme, onToggleTheme }: Props) {
  return (
    <header className="glass-header sticky top-0 z-30 border-b border-line/70">
      <div className="mx-auto flex h-[60px] max-w-[1520px] items-center gap-3 px-4 sm:px-6">
        <a href="./" className="flex items-center gap-2.5" aria-label="Relis — accueil">
          <Logo size={30} />
          <span className="text-[20px] font-bold tracking-[-0.02em] text-ink">Relis</span>
          <span className="hidden text-[13px] font-medium text-faint md:inline">— l’art de la relecture</span>
        </a>

        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <label className="relative flex items-center">
            <span className="sr-only">Langue du texte</span>
            <select
              value={settings.language}
              onChange={(e) => onChange({ language: e.target.value })}
              className="h-9 max-w-[170px] appearance-none rounded-lg border border-line bg-surface pr-8 pl-3 text-[13.5px] font-medium text-ink-soft hover:border-line-strong focus:border-brand focus:outline-none sm:max-w-none"
            >
              {UI_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
            <svg className="pointer-events-none absolute right-2.5 text-muted" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </label>
          {settings.language === 'auto' && detected && (
            <span className="hidden text-[12.5px] text-muted lg:inline" title={`Confiance : ${Math.round(detected.detectedLanguage.confidence * 100)} %`}>
              Détectée : <span className="font-medium text-ink-soft">{LANGUAGE_NAMES[detected.code] ?? detected.name}</span>
            </span>
          )}

          <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-[13px] font-medium text-ink-soft select-none" title="Ajoute les règles typographiques exigeantes (guillemets, apostrophes, espaces insécables…)">
            <span className="hidden sm:inline">Mode exigeant</span>
            <span className="relative inline-flex">
              <input
                type="checkbox"
                className="peer sr-only"
                checked={settings.level === 'picky'}
                onChange={(e) => onChange({ level: e.target.checked ? 'picky' : 'default' })}
              />
              <span className="h-5 w-9 rounded-full bg-line-strong transition-colors peer-checked:bg-brand peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand" />
              <span className="absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
            </span>
          </label>

          <button
            type="button"
            onClick={onToggleTheme}
            className="grid size-9 place-items-center rounded-lg border border-line text-ink-soft transition-colors hover:border-line-strong hover:text-ink"
            aria-label={theme === 'dark' ? 'Passer en thème clair' : 'Passer en thème sombre'}
            title={theme === 'dark' ? 'Thème clair' : 'Thème sombre'}
          >
            {theme === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="grid size-9 place-items-center rounded-lg border border-line text-ink-soft hover:border-line-strong hover:text-ink"
            aria-label="Réglages"
            title="Réglages"
          >
            <IconSettings size={18} />
          </button>
        </div>
      </div>
    </header>
  );
}
