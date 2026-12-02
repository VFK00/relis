/** L'éditeur tourne-t-il comme page de l'extension Firefox (moz-extension://…/editor/) ? */
export const IN_EXTENSION = typeof location !== 'undefined' && /-extension:$/.test(location.protocol);

/** Ouvert dans le panneau latéral de Firefox (editor/index.html?sidebar) : mise en page étroite. */
export const IN_SIDEBAR = IN_EXTENSION && new URLSearchParams(location.search).has('sidebar');

interface StorageArea {
  get(key: string): Promise<Record<string, unknown>>;
  remove(key: string): Promise<void>;
}
type ChangeListener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
interface StorageApi {
  local?: StorageArea;
  onChanged?: { addListener(fn: ChangeListener): void; removeListener(fn: ChangeListener): void };
}
const storageApi = (): StorageApi | null => (globalThis as { browser?: { storage?: StorageApi } }).browser?.storage ?? null;
const storage = (): StorageArea | null => storageApi()?.local ?? null;

const HANDOFF_KEY = 'relis:editor-handoff';

/** Texte confié par un champ de page (« Ouvrir dans l'éditeur Relis »), lu une seule fois. */
export async function takeHandoffText(): Promise<string | null> {
  const area = IN_EXTENSION ? storage() : null;
  if (!area) return null;
  try {
    const value = (await area.get(HANDOFF_KEY))[HANDOFF_KEY] as { text?: unknown; at?: unknown } | undefined;
    await area.remove(HANDOFF_KEY);
    if (!value || typeof value.text !== 'string' || typeof value.at !== 'number') return null;
    return Date.now() - value.at < 60_000 ? value.text : null;
  } catch {
    return null;
  }
}

/**
 * Panneau latéral déjà ouvert : reçoit le texte des champs (« Ouvrir dans l'éditeur Relis ») au fil de l'eau.
 * Renvoie la fonction de désabonnement.
 */
export function onHandoffText(receive: (text: string) => void): () => void {
  const api = IN_SIDEBAR ? storageApi() : null;
  if (!api?.onChanged) return () => undefined;
  const listener: ChangeListener = (changes, area) => {
    const value = area === 'local' ? (changes[HANDOFF_KEY]?.newValue as { sidebar?: unknown } | undefined) : undefined;
    if (!value?.sidebar) return;
    void takeHandoffText().then((text) => {
      if (text !== null) receive(text);
    });
  };
  api.onChanged.addListener(listener);
  return () => api.onChanged?.removeListener(listener);
}
