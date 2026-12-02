import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Dictionnaires personnels (endpoint /v2/words). En mémoire par défaut ; persistance JSON
 * uniquement si WORDS_FILE est défini. On ne stocke que les mots explicitement ajoutés par
 * l'utilisateur - jamais les textes analysés.
 */
/** Limites : un dictionnaire personnel n'est pas un espace de stockage. */
export const WORDS_LIMITS = { users: 10_000, wordsPerUser: 5_000, userLength: 512, wordLength: 100 } as const;

export type AddResult = 'added' | 'invalid' | 'full';

export class WordsStore {
  private readonly users = new Map<string, Set<string>>();
  /** Listes triées en cache : la vérification ne retrie plus 5 000 mots à chaque requête. */
  private readonly sorted = new Map<string, string[]>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly file: string | null) {
    if (file && existsSync(file)) {
      try {
        const data = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string[]>;
        for (const [user, words] of Object.entries(data)) if (Array.isArray(words)) this.users.set(user, new Set(words.filter((w) => typeof w === 'string')));
      } catch {
        // Fichier illisible : on le met de côté au lieu de l'écraser au premier ajout (perte
        // définitive de tous les dictionnaires), et on repart d'un dictionnaire vide.
        try {
          renameSync(file, `${file}.illisible-${Date.now()}`);
        } catch {
          /* tant pis : la prochaine écriture le remplacera */
        }
      }
    }
  }

  list(user: string): string[] {
    const cached = this.sorted.get(user);
    if (cached) return cached;
    const list = [...(this.users.get(user) ?? [])].sort((a, b) => a.localeCompare(b));
    if (this.users.has(user)) this.sorted.set(user, list);
    return list;
  }

  add(user: string, word: string): AddResult {
    const clean = word.normalize('NFC').trim();
    if (!clean || clean.length > WORDS_LIMITS.wordLength || /\s/.test(clean) || user.length > WORDS_LIMITS.userLength) return 'invalid';
    let set = this.users.get(user);
    if (!set) {
      if (this.users.size >= WORDS_LIMITS.users) return 'full';
      set = new Set();
      this.users.set(user, set);
    }
    if (set.has(clean)) return 'added';
    if (set.size >= WORDS_LIMITS.wordsPerUser) return 'full';
    set.add(clean);
    this.sorted.delete(user);
    this.persist();
    return 'added';
  }

  remove(user: string, word: string): boolean {
    const removed = this.users.get(user)?.delete(word.normalize('NFC').trim()) ?? false;
    if (removed) {
      this.sorted.delete(user);
      this.persist();
    }
    return removed;
  }

  /** Écriture regroupée (au plus une toutes les 500 ms) au lieu d'une réécriture complète par ajout. */
  private persist(): void {
    if (!this.file || this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flush();
    }, 500);
    this.persistTimer.unref?.();
  }

  flush(): void {
    if (!this.file) return;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    mkdirSync(path.dirname(this.file), { recursive: true });
    // Écriture atomique : un arrêt brutal pendant l'écriture ne laisse jamais un fichier tronqué.
    const temporary = `${this.file}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(Object.fromEntries([...this.users].map(([u, w]) => [u, [...w]])), null, 2));
    renameSync(temporary, this.file);
  }
}
