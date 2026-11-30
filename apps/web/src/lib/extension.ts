/** L'éditeur tourne-t-il comme page de l'extension Firefox (moz-extension://…/editor/) ? */
export const IN_EXTENSION = typeof location !== 'undefined' && /-extension:$/.test(location.protocol);

interface StorageArea {
  get(key: string): Promise<Record<string, unknown>>;
  remove(key: string): Promise<void>;
}
const storage = (): StorageArea | null =>
  ((globalThis as { browser?: { storage?: { local?: StorageArea } } }).browser?.storage?.local ?? null);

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
