import { CheckError, checkRemote, fetchLanguages, filterPersonalDictionary, type CheckResponse } from '@relis/engine/client';
import { LocalEngine } from './localEngine.ts';
import type { Settings } from './settings.ts';

export type Via = 'api' | 'local';

export interface CheckResult {
  response: CheckResponse;
  via: Via;
  /** Le serveur était injoignable : résultat du moteur local (mode dégradé). */
  fallback: boolean;
  durationMs: number;
}

export interface CheckRequest {
  text: string;
  settings: Settings;
}

/**
 * Délai avant de retenter le serveur après un échec (mode automatique) : 30 s, puis doublé à
 * chaque nouvel échec jusqu'à 10 min. Un serveur absent ne remplit plus la console d'erreurs.
 */
const RETRY_AFTER_MS = 30_000;
const RETRY_MAX_MS = 10 * 60_000;

/**
 * Choisit le moteur : serveur HTTP (/v2/check) ou moteur local (Web Worker).
 * En mode automatique, un serveur injoignable bascule vers le moteur local (nouvel essai espacé).
 */
export class CheckerService {
  readonly local = new LocalEngine();
  private apiDownUntil = 0;
  private failures = 0;
  lastApiError: string | null = null;

  async check({ text, settings }: CheckRequest, signal: AbortSignal): Promise<CheckResult> {
    const started = performance.now();
    const disabledRules = settings.disabledRules.map((r) => r.id);
    const useApi = settings.mode === 'api' || (settings.mode === 'auto' && Date.now() >= this.apiDownUntil);

    if (useApi) {
      try {
        const response = await checkRemote(
          settings.apiUrl,
          {
            text,
            language: settings.language,
            level: settings.level,
            disabledRules,
            username: settings.username || undefined,
            apiKey: settings.apiKey || undefined,
          },
          { signal, timeoutMs: settings.mode === 'api' ? 15_000 : 6_000 },
        );
        this.apiDownUntil = 0;
        this.failures = 0;
        this.lastApiError = null;
        return {
          response: { ...response, matches: filterPersonalDictionary(text, response.matches, settings.personalDictionary) },
          via: 'api',
          fallback: false,
          durationMs: performance.now() - started,
        };
      } catch (error) {
        if (error instanceof CheckError && error.kind === 'aborted') throw new DOMException('Annulé', 'AbortError');
        this.lastApiError = error instanceof Error ? error.message : String(error);
        if (settings.mode === 'api') throw error;
        this.failures++;
        this.apiDownUntil = Date.now() + Math.min(RETRY_MAX_MS, RETRY_AFTER_MS * 2 ** (this.failures - 1));
      }
    }

    const response = await this.local.check(
      {
        text,
        language: settings.language,
        level: settings.level,
        disabledRules,
        personalWords: settings.personalDictionary,
      },
      signal,
    );
    return { response, via: 'local', fallback: settings.mode !== 'local', durationMs: performance.now() - started };
  }

  /** Force une nouvelle tentative du serveur à la prochaine vérification. */
  resetApi(): void {
    this.apiDownUntil = 0;
    this.failures = 0;
  }

  async testConnection(apiUrl: string): Promise<{ ok: true; languages: number } | { ok: false; message: string }> {
    try {
      const languages = await fetchLanguages(apiUrl, { timeoutMs: 4000 });
      this.apiDownUntil = 0;
      this.failures = 0;
      return { ok: true, languages: languages.length };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }
}
