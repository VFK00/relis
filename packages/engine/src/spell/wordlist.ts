/**
 * Liste de mots compacte : toutes les formes concaténées dans UNE chaîne + un tableau
 * d'offsets (Uint32Array). La recherche est binaire (comparaison par unités de code, même
 * ordre que le tri effectué au moment de la compilation du dictionnaire).
 *
 * Arbitrage : un `Set<string>` de 450 000 formes coûte ~35 Mo et autant d'objets pour le GC ;
 * cette structure en coûte ~12 Mo avec ~20 comparaisons par recherche (≈1 µs) - largement
 * suffisant pour la génération de suggestions (quelques centaines de recherches par mot).
 */
export class PackedWordList {
  private constructor(
    private readonly data: string,
    private readonly offsets: Uint32Array,
  ) {}

  get size(): number {
    return this.offsets.length - 1;
  }

  /** Décode le format « front-codé » produit par scripts/build-dictionaries.mjs. */
  static fromFrontCoded(source: string): PackedWordList {
    const words: string[] = [];
    let previous = '';
    let lineStart = 0;
    const length = source.length;
    while (lineStart < length) {
      let lineEnd = source.indexOf('\n', lineStart);
      if (lineEnd === -1) lineEnd = length;
      if (lineEnd > lineStart) {
        const prefix = source.charCodeAt(lineStart) - 48;
        const word = previous.slice(0, prefix) + source.slice(lineStart + 1, lineEnd);
        words.push(word);
        previous = word;
      }
      lineStart = lineEnd + 1;
    }
    return PackedWordList.fromSortedWords(words);
  }

  /** Construit la liste à partir de mots déjà triés (tri JS par défaut). */
  static fromSortedWords(words: readonly string[]): PackedWordList {
    const offsets = new Uint32Array(words.length + 1);
    let position = 0;
    for (let i = 0; i < words.length; i++) {
      offsets[i] = position;
      position += words[i]!.length;
    }
    offsets[words.length] = position;
    return new PackedWordList(words.join(''), offsets);
  }

  static fromWords(words: Iterable<string>): PackedWordList {
    return PackedWordList.fromSortedWords([...new Set(words)].sort());
  }

  private compareAt(index: number, word: string): number {
    const start = this.offsets[index]!;
    const end = this.offsets[index + 1]!;
    const entryLength = end - start;
    const n = Math.min(entryLength, word.length);
    for (let i = 0; i < n; i++) {
      const diff = this.data.charCodeAt(start + i) - word.charCodeAt(i);
      if (diff !== 0) return diff;
    }
    return entryLength - word.length;
  }

  has(word: string): boolean {
    if (!word) return false;
    let low = 0;
    let high = this.size - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const cmp = this.compareAt(mid, word);
      if (cmp === 0) return true;
      if (cmp < 0) low = mid + 1;
      else high = mid - 1;
    }
    return false;
  }

  /** Vrai si au moins une forme commence par `prefix` (recherche binaire de la borne inférieure). */
  hasPrefix(prefix: string): boolean {
    if (!prefix) return this.size > 0;
    let low = 0;
    let high = this.size;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.compareAt(mid, prefix) < 0) low = mid + 1;
      else high = mid;
    }
    if (low >= this.size) return false;
    const start = this.offsets[low]!;
    if (this.offsets[low + 1]! - start < prefix.length) return false;
    return this.data.startsWith(prefix, start);
  }

  wordAt(index: number): string {
    return this.data.slice(this.offsets[index]!, this.offsets[index + 1]!);
  }
}
