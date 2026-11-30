/** Réglages de l'extension, stockés dans browser.storage.local (jamais synchronisés). */
export interface ExtensionSettings {
  enabled: boolean;
  apiUrl: string;
  apiKey: string;
  username: string;
  /** `auto` ou un code de langue (`fr-FR`, `en-US`…). */
  language: string;
  level: 'default' | 'picky';
  /** Domaines où l'extension est désactivée (« Désactiver sur ce site »). */
  disabledDomains: string[];
  personalDictionary: string[];
  disabledRules: string[];
  /** Utiliser le moteur intégré si le serveur est injoignable. */
  localFallback: boolean;
  /** Vérifier aussi les éditeurs riches (contenteditable). */
  checkContentEditable: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  enabled: true,
  apiUrl: 'http://localhost:8010',
  apiKey: '',
  username: '',
  language: 'auto',
  level: 'default',
  disabledDomains: [],
  personalDictionary: [],
  disabledRules: [],
  localFallback: true,
  checkContentEditable: true,
};

const KEY = 'settings';

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

export function sanitize(raw: unknown): ExtensionSettings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof ExtensionSettings, unknown>>;
  return {
    enabled: value.enabled !== false,
    apiUrl: typeof value.apiUrl === 'string' && value.apiUrl.trim() ? value.apiUrl.trim() : DEFAULT_SETTINGS.apiUrl,
    apiKey: typeof value.apiKey === 'string' ? value.apiKey : '',
    username: typeof value.username === 'string' ? value.username : '',
    language: typeof value.language === 'string' && value.language ? value.language : 'auto',
    level: value.level === 'picky' ? 'picky' : 'default',
    disabledDomains: strings(value.disabledDomains).map((d) => d.trim().toLowerCase()).filter(Boolean),
    personalDictionary: strings(value.personalDictionary),
    disabledRules: strings(value.disabledRules),
    localFallback: value.localFallback !== false,
    checkContentEditable: value.checkContentEditable !== false,
  };
}

export async function getSettings(): Promise<ExtensionSettings> {
  const stored = await browser.storage.local.get(KEY);
  return sanitize(stored[KEY]);
}

export async function updateSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const next = sanitize({ ...(await getSettings()), ...patch });
  await browser.storage.local.set({ [KEY]: next });
  return next;
}

export function onSettingsChanged(listener: (settings: ExtensionSettings) => void): void {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) listener(sanitize(changes[KEY].newValue));
  });
}

/** Le domaine (ou l'un de ses parents) est-il exclu ? `mail.example.org` est couvert par `example.org`. */
export function isDomainDisabled(hostname: string, settings: ExtensionSettings): boolean {
  const host = hostname.toLowerCase();
  return settings.disabledDomains.some((d) => host === d || host.endsWith(`.${d}`));
}
