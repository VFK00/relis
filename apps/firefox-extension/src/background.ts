/**
 * Script d'arrière-plan : seul point de sortie réseau de l'extension.
 * Les content scripts lui envoient le texte d'un champ ; il interroge le serveur /v2/check
 * configuré (hors CSP de la page) ou, en secours, le moteur intégré.
 */
import { Engine, MemoryCache, type CheckOptions, type DictionaryId } from '@relis/engine';
import type { EngineWorkerRequest, EngineWorkerResponse } from './engine.worker.ts';
import { CheckError, checkRemote, fetchLanguages, filterPersonalDictionary, type CheckResponse } from '@relis/engine/client';
import type { CheckReply, RequestMessage, StatusReply, TestReply, Via } from './shared/messages.ts';
import { getSettings } from './shared/settings.ts';

const RETRY_AFTER_MS = 30_000;
const controllers = new Map<string, AbortController>();
let apiDownUntil = 0;
let apiState: StatusReply['api'] = 'unknown';
let lastError: string | null = null;
let lastVia: Via | null = null;
let inlineEngine: Engine | null = null;

/** Moteur en ligne (repli si les Web Workers sont indisponibles). */
function engine(): Engine {
  inlineEngine ??= new Engine({
    // Cache réduit dans le navigateur (1 000 segments) : le serveur garde 5 000.
    cache: new MemoryCache({ maxEntries: 1000 }),
    dictionaries: {
      async load(id: DictionaryId) {
        const response = await fetch(browser.runtime.getURL(`dicts/${id}.txt`));
        if (!response.ok) throw new Error(`Dictionnaire ${id} absent du paquet`);
        return response.text();
      },
    },
  });
  return inlineEngine;
}

/**
 * Analyse locale dans un Web Worker dédié. Sous Firefox, l'arrière-plan MV3 est une « event page »
 * (un document) : il peut créer des Workers, contrairement au service worker de Chromium.
 */
class WorkerEngine {
  private worker: Worker | null = null;
  private broken = false;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (r: CheckResponse) => void; reject: (e: Error) => void }>();

  private ensure(): Worker | null {
    if (this.worker || this.broken) return this.worker;
    try {
      const worker = new Worker(browser.runtime.getURL('engine-worker.js'));
      worker.addEventListener('message', (event: MessageEvent<EngineWorkerResponse>) => {
        const message = event.data;
        const entry = this.pending.get(message.id);
        if (!entry) return;
        this.pending.delete(message.id);
        if (message.type === 'result') entry.resolve(message.response);
        else entry.reject(new Error(message.message));
      });
      worker.addEventListener('error', () => {
        this.broken = true;
        for (const [, entry] of this.pending) entry.reject(new Error('worker indisponible'));
        this.pending.clear();
        this.worker = null;
      });
      worker.postMessage({ type: 'init', dictionaryBase: browser.runtime.getURL('dicts/') } satisfies EngineWorkerRequest);
      this.worker = worker;
    } catch {
      this.broken = true;
    }
    return this.worker;
  }

  async check(options: Omit<CheckOptions, 'signal'>, signal: AbortSignal): Promise<CheckResponse> {
    const worker = this.ensure();
    if (!worker) return engine().check({ ...options, signal });
    const id = this.nextId++;
    try {
      return await new Promise<CheckResponse>((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        signal.addEventListener(
          'abort',
          () => {
            if (!this.pending.delete(id)) return;
            worker.postMessage({ type: 'cancel', id } satisfies EngineWorkerRequest);
            reject(new DOMException('Annulé', 'AbortError'));
          },
          { once: true },
        );
        worker.postMessage({ type: 'check', id, options } satisfies EngineWorkerRequest);
      });
    } catch (error) {
      if (signal.aborted || !this.broken) throw error;
      return engine().check({ ...options, signal }); // le worker a planté : repli en ligne
    }
  }
}

const localEngine = new WorkerEngine();

async function check(message: Extract<RequestMessage, { type: 'check' }>, senderKey: string): Promise<CheckReply> {
  const key = `${senderKey}:${message.fieldKey}`;
  controllers.get(key)?.abort();
  const controller = new AbortController();
  controllers.set(key, controller);
  const settings = await getSettings();
  // Le texte d'un éditeur riche contient des sauts de ligne « virtuels » : on ignore les espaces multiples.
  const disabledRules = [...settings.disabledRules, ...(message.contentEditable ? ['WHITESPACE_RULE'] : [])];

  const finish = (response: CheckResponse, via: Via, fallback: boolean): CheckReply => {
    lastVia = via;
    return { ok: true, via, fallback, response: { ...response, matches: filterPersonalDictionary(message.text, response.matches, settings.personalDictionary) } };
  };

  try {
    if (Date.now() >= apiDownUntil || !settings.localFallback) {
      try {
        const response = await checkRemote(
          settings.apiUrl,
          {
            text: message.text,
            language: settings.language,
            level: settings.level,
            disabledRules,
            username: settings.username || undefined,
            apiKey: settings.apiKey || undefined,
          },
          { signal: controller.signal, timeoutMs: 8000 },
        );
        apiState = 'ok';
        apiDownUntil = 0;
        lastError = null;
        return finish(response, 'api', false);
      } catch (error) {
        if (error instanceof CheckError && error.kind === 'aborted') return { ok: false, error: 'annulé', aborted: true };
        apiState = 'down';
        lastError = error instanceof Error ? error.message : String(error);
        if (!settings.localFallback) return { ok: false, error: lastError };
        apiDownUntil = Date.now() + RETRY_AFTER_MS;
      }
    }
    const response = await localEngine.check(
      {
        text: message.text,
        language: settings.language,
        level: settings.level,
        disabledRules,
        personalWords: settings.personalDictionary,
      },
      controller.signal,
    );
    return finish(response, 'local', true);
  } catch (error) {
    if (controller.signal.aborted) return { ok: false, error: 'annulé', aborted: true };
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    if (controllers.get(key) === controller) controllers.delete(key);
  }
}

/** Le panneau latéral Relis est-il ouvert dans cette fenêtre ? (Firefox Android : pas de panneau.) */
function sidebarOpen(windowId: number | undefined): Promise<boolean> {
  if (!browser.sidebarAction?.isOpen) return Promise.resolve(false);
  return browser.sidebarAction.isOpen(windowId === undefined ? {} : { windowId }).catch(() => false);
}

browser.runtime.onMessage.addListener((raw: unknown, sender: browser.runtime.MessageSender) => {
  const message = raw as RequestMessage;
  const senderKey = `${sender.tab?.id ?? 'x'}:${sender.frameId ?? 0}`;
  switch (message?.type) {
    case 'check':
      return check(message, senderKey);
    case 'cancel':
      controllers.get(`${senderKey}:${message.fieldKey}`)?.abort();
      return undefined;
    case 'status':
      return getSettings().then((s): StatusReply => ({ apiUrl: s.apiUrl, api: apiState, lastError, lastVia }));
    case 'testApi':
      return fetchLanguages(message.apiUrl, { timeoutMs: 4000 }).then(
        (languages): TestReply => {
          apiState = 'ok';
          apiDownUntil = 0;
          return { ok: true, languages: languages.length };
        },
        (error: unknown): TestReply => {
          apiState = 'down';
          return { ok: false, error: error instanceof Error ? error.message : String(error) };
        },
      );
    case 'openEditor':
      // Le texte du champ est confié à l'éditeur intégré via le stockage local de l'extension.
      // Si le panneau latéral Relis est ouvert dans cette fenêtre, il reçoit le texte (il écoute ce stockage) ;
      // sinon, nouvel onglet. (sidebarAction.open() exige un geste de l'utilisateur, impossible depuis ce message.)
      return sidebarOpen(sender.tab?.windowId).then((inSidebar) =>
        (message.text ? browser.storage.local.set({ 'relis:editor-handoff': { text: message.text, at: Date.now(), sidebar: inSidebar } }) : Promise.resolve())
          .then(() => (inSidebar ? undefined : browser.tabs.create({ url: browser.runtime.getURL('editor/index.html') })))
          .then(() => ({ ok: true, sidebar: inSidebar })),
      );
    default:
      return undefined;
  }
});

browser.storage.onChanged.addListener((changes, area) => {
  // Nouvelle adresse de serveur : on retente immédiatement.
  if (area === 'local' && changes.settings) {
    apiDownUntil = 0;
    apiState = 'unknown';
  }
});

/**
 * Reformulation avec Ollama depuis l'éditeur embarqué. Ollama refuse (403) toute requête dont
 * l'en-tête `Origin` n'est pas dans sa liste, et `moz-extension://` n'y figure pas par défaut :
 * sans ce correctif, il faudrait lancer Ollama avec OLLAMA_ORIGINS. On retire donc `Origin`, mais
 * seulement pour les requêtes émises par Relis lui-même vers Ollama sur cet ordinateur : la
 * protection d'Ollama contre les sites web reste entière.
 */
const OWN_ORIGIN = browser.runtime.getURL('').replace(/\/$/, '');
browser.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    const from = details.originUrl ?? details.documentUrl ?? '';
    if (!from.startsWith(`${OWN_ORIGIN}/`) || !new URL(details.url).pathname.startsWith('/api/')) return {};
    return { requestHeaders: details.requestHeaders?.filter((h) => h.name.toLowerCase() !== 'origin') };
  },
  { urls: ['http://localhost/*', 'http://127.0.0.1/*', 'http://[::1]/*'] },
  ['blocking', 'requestHeaders'],
);
