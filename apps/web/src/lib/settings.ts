export type EngineMode = 'auto' | 'api' | 'local';

export interface DisabledRule {
  id: string;
  description: string;
}

export interface Settings {
  mode: EngineMode;
  apiUrl: string;
  apiKey: string;
  username: string;
  language: string;
  level: 'default' | 'picky';
  personalDictionary: string[];
  disabledRules: DisabledRule[];
  /** Conserver le brouillon dans ce navigateur (désactivé par défaut). */
  saveDraft: boolean;
  /** Reformulation par IA : Ollama local par défaut, Claude ou API compatible en option. */
  rephrase: RephraseSettings;
}

import { IN_EXTENSION } from './extension.ts';
import { DEFAULT_REPHRASE, type RephraseSettings } from './rephrase.ts';

export const DEFAULT_SETTINGS: Settings = {
  // Dans l'extension, le moteur intégré répond tout de suite (pas d'attente d'un serveur absent).
  mode: IN_EXTENSION ? 'local' : 'auto',
  apiUrl: 'http://localhost:8010',
  apiKey: '',
  username: '',
  language: 'auto',
  level: 'default',
  personalDictionary: [],
  disabledRules: [],
  saveDraft: false,
  rephrase: { ...DEFAULT_REPHRASE },
};

const SETTINGS_KEY = 'relis:settings:v1';
const DRAFT_KEY = 'relis:draft:v1';

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function parseRephrase(value: unknown): RephraseSettings {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof RephraseSettings, unknown>>;
  const str = (key: keyof RephraseSettings) => (typeof v[key] === 'string' ? (v[key] as string) : (DEFAULT_REPHRASE[key] as string));
  return {
    provider: v.provider === 'claude' || v.provider === 'openai' || v.provider === 'ollama' ? v.provider : DEFAULT_REPHRASE.provider,
    ollamaUrl: str('ollamaUrl') || DEFAULT_REPHRASE.ollamaUrl,
    ollamaModel: str('ollamaModel') || DEFAULT_REPHRASE.ollamaModel,
    claudeKey: str('claudeKey'),
    claudeModel: str('claudeModel') || DEFAULT_REPHRASE.claudeModel,
    openaiUrl: str('openaiUrl'),
    openaiKey: str('openaiKey'),
    openaiModel: str('openaiModel'),
  };
}

/** Lecture tolérante : toute valeur invalide retombe sur la valeur par défaut. */
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Record<keyof Settings, unknown>>;
    const mode = parsed.mode === 'api' || parsed.mode === 'local' || parsed.mode === 'auto' ? parsed.mode : DEFAULT_SETTINGS.mode;
    return {
      mode,
      apiUrl: typeof parsed.apiUrl === 'string' && parsed.apiUrl ? parsed.apiUrl : DEFAULT_SETTINGS.apiUrl,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      username: typeof parsed.username === 'string' ? parsed.username : '',
      language: typeof parsed.language === 'string' && parsed.language ? parsed.language : DEFAULT_SETTINGS.language,
      level: parsed.level === 'picky' ? 'picky' : 'default',
      personalDictionary: isStringArray(parsed.personalDictionary) ? parsed.personalDictionary : [],
      disabledRules: Array.isArray(parsed.disabledRules)
        ? parsed.disabledRules.filter(
            (r): r is DisabledRule => typeof r === 'object' && r !== null && typeof (r as DisabledRule).id === 'string' && typeof (r as DisabledRule).description === 'string',
          )
        : [],
      saveDraft: parsed.saveDraft === true,
      rephrase: parseRephrase(parsed.rephrase),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    if (!settings.saveDraft) localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* stockage indisponible (navigation privée stricte) : réglages non persistés */
  }
}

export function loadDraft(): string | null {
  try {
    return localStorage.getItem(DRAFT_KEY);
  } catch {
    return null;
  }
}

export function saveDraft(text: string): void {
  try {
    localStorage.setItem(DRAFT_KEY, text);
  } catch {
    /* quota dépassé : on ignore */
  }
}
