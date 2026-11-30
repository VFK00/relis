/** Utilitaires réservés à Node.js (lecture des dictionnaires compilés sur disque). */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { DictionaryProvider } from './engine.ts';
import type { DictionaryId } from './languages.ts';

export const DEFAULT_DICTIONARY_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dictionaries');

export function fileDictionaryProvider(directory: string = DEFAULT_DICTIONARY_DIR): DictionaryProvider {
  return {
    async load(id: DictionaryId): Promise<string> {
      const file = path.join(directory, `${id}.txt`);
      if (!existsSync(file)) {
        throw new Error(`Dictionnaire introuvable : ${file}. Lancez « npm run dicts » à la racine du projet.`);
      }
      return readFile(file, 'utf8');
    },
  };
}
