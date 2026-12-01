import type { LanguageDef } from '../languages.ts';

/**
 * Adaptateur de style/reformulation optionnel (LLM local ou distant).
 *
 * Arbitrage : les règles déterministes sont rapides (<5 ms par paragraphe), reproductibles et
 * testables ; un LLM propose des reformulations plus riches mais coûte 0,5 à 5 s, peut halluciner
 * et envoie le texte à un tiers. Il est donc DÉSACTIVÉ par défaut, n'intervient qu'en complément
 * (catégorie STYLE), et ses positions sont recalculées par recherche du passage cité plutôt que
 * de faire confiance aux offsets renvoyés par le modèle.
 */
export interface StyleSuggestion {
  /** Passage exact du texte à remplacer. */
  original: string;
  replacement: string;
  message: string;
}

export interface StyleAdapter {
  readonly name: string;
  suggest(input: { text: string; language: LanguageDef; signal?: AbortSignal }): Promise<StyleSuggestion[]>;
}

export interface OpenAICompatibleOptions {
  /** Ex. `http://localhost:11434/v1` (Ollama) ou `https://api.openai.com/v1`. */
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const LANGUAGE_NAMES: Record<string, string> = { fr: 'French', en: 'English', es: 'Spanish', de: 'German' };

function combineSignals(signals: Array<AbortSignal | undefined>): AbortSignal {
  const controller = new AbortController();
  for (const signal of signals) {
    if (!signal) continue;
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
  }
  return controller.signal;
}

/** Adaptateur pour toute API compatible « chat completions » (OpenAI, Ollama, LM Studio, vLLM…). */
export class OpenAICompatibleStyleAdapter implements StyleAdapter {
  readonly name: string;

  constructor(private readonly options: OpenAICompatibleOptions) {
    this.name = `llm:${options.model}`;
  }

  async suggest({ text, language, signal }: { text: string; language: LanguageDef; signal?: AbortSignal }): Promise<StyleSuggestion[]> {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new Error('timeout')), this.options.timeoutMs ?? 8000);
    try {
      const fetchImpl = this.options.fetchImpl ?? fetch;
      const response = await fetchImpl(`${this.options.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.options.apiKey ? { Authorization: `Bearer ${this.options.apiKey}` } : {}),
        },
        signal: combineSignals([signal, timeout.signal]),
        body: JSON.stringify({
          model: this.options.model,
          temperature: 0.2,
          messages: [
            {
              role: 'system',
              content:
                `You are a careful ${LANGUAGE_NAMES[language.base] ?? 'English'} copy editor. Suggest at most 3 STYLE improvements ` +
                '(wordiness, clumsy phrasing, register). Do not fix spelling or grammar. Reply ONLY with JSON: ' +
                '{"suggestions":[{"original":"exact substring of the text","replacement":"...","message":"short explanation in the same language"}]}',
            },
            { role: 'user', content: text },
          ],
        }),
      });
      if (!response.ok) return [];
      const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = payload.choices?.[0]?.message?.content ?? '';
      const json = content.match(/\{[\s\S]*\}/)?.[0];
      if (!json) return [];
      const parsed = JSON.parse(json) as { suggestions?: unknown };
      if (!Array.isArray(parsed.suggestions)) return [];
      return parsed.suggestions
        .filter(
          (s): s is StyleSuggestion =>
            typeof s === 'object' && s !== null && typeof (s as StyleSuggestion).original === 'string' && typeof (s as StyleSuggestion).replacement === 'string',
        )
        .map((s) => ({ original: s.original, replacement: s.replacement, message: typeof s.message === 'string' ? s.message : '' }))
        .filter((s) => s.original.length > 0 && s.original !== s.replacement && text.includes(s.original));
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }
}
