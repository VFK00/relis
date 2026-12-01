import { isConfidentMatch, issueGroup, type IssueGroup, type Match } from '@relis/engine/client';

export interface TextStats {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  sentences: number;
  paragraphs: number;
  /** Minutes de lecture silencieuse (≈ 230 mots/min). */
  readingMinutes: number;
  /** Minutes de lecture à voix haute (≈ 150 mots/min). */
  speakingMinutes: number;
  avgSentenceLength: number;
  longSentences: number;
  /** Indice de lisibilité de 0 à 100 (Kandel et Moles pour le français, Flesch sinon), null si trop court. */
  readability: number | null;
}

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const VOWELS = /[aeiouyàâäéèêëîïôöùûüœæ]+/gi;

function syllables(word: string, french: boolean): number {
  const lower = word.toLowerCase();
  let count = (lower.match(VOWELS) ?? []).length;
  // « e » muet final (français) / « e » final (anglais) : on ne compte pas la dernière syllabe.
  if (count > 1 && (french ? /[^aeiouy]es?$/.test(lower) : /[^aeiouy]e$/.test(lower))) count--;
  return Math.max(1, count);
}

export function computeStats(text: string, language: string | null): TextStats {
  const words = text.match(WORD) ?? [];
  const sentenceList = text
    .split(/(?<=[.!?…])\s+|\n+/u)
    .map((s) => s.trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
  const sentenceWords = sentenceList.map((s) => (s.match(WORD) ?? []).length);
  const sentences = sentenceList.length;
  const french = !language || language.startsWith('fr');
  let readability: number | null = null;
  if (words.length >= 12 && sentences > 0) {
    const wps = words.length / sentences;
    const spw = words.reduce((sum, w) => sum + syllables(w, french), 0) / words.length;
    const raw = french ? 207 - 1.015 * wps - 73.6 * spw : 206.835 - 1.015 * wps - 84.6 * spw;
    readability = Math.max(0, Math.min(100, Math.round(raw)));
  }
  return {
    words: words.length,
    characters: text.length,
    charactersNoSpaces: text.replace(/\s/g, '').length,
    sentences,
    paragraphs: text.split(/\n\s*\n/).filter((p) => p.trim()).length,
    readingMinutes: words.length / 230,
    speakingMinutes: words.length / 150,
    avgSentenceLength: sentences ? words.length / sentences : 0,
    longSentences: sentenceWords.filter((n) => n > 30).length,
    readability,
  };
}

export function readabilityLabel(score: number): string {
  if (score >= 80) return 'Très facile';
  if (score >= 70) return 'Facile';
  if (score >= 60) return 'Assez facile';
  if (score >= 50) return 'Standard';
  if (score >= 40) return 'Assez difficile';
  if (score >= 30) return 'Difficile';
  return 'Très difficile';
}

export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return '0 s';
  const seconds = Math.round(minutes * 60);
  if (seconds < 60) return `${Math.max(seconds, 1)} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m} min ${s.toString().padStart(2, '0')}` : `${m} min`;
}

const WEIGHTS: Record<IssueGroup, number> = { spelling: 1, grammar: 1, punctuation: 0.4, style: 0.3 };

/** Note de relecture de 0 à 100 : décroît avec la densité d'alertes pondérées pour 100 mots. */
export function qualityScore(matches: Match[], words: number): number | null {
  if (words === 0) return null;
  const weighted = matches.reduce((sum, m) => sum + WEIGHTS[issueGroup(m)], 0);
  const density = (weighted / Math.max(words, 20)) * 100;
  return Math.round(100 * Math.exp(-density / 10));
}

export function scoreLabel(score: number): { title: string; tone: 'ok' | 'good' | 'warn' | 'bad' } {
  if (score >= 95) return { title: 'Impeccable', tone: 'ok' };
  if (score >= 80) return { title: 'Très bon', tone: 'good' };
  if (score >= 55) return { title: 'À peaufiner', tone: 'warn' };
  return { title: 'À relire', tone: 'bad' };
}

/**
 * Alertes corrigeables d'un coup : le moteur est confiant dans la première suggestion
 * (« chevals » → « chevaux » oui, « erreure » → « erreur » ou « erreurs » non), sans chevauchement.
 */
export function fixableMatches(matches: Match[]): Match[] {
  const result: Match[] = [];
  let cursor = -1;
  for (const m of [...matches].sort((a, b) => a.offset - b.offset || a.length - b.length)) {
    if (!isConfidentMatch(m) || m.offset < cursor) continue;
    result.push(m);
    cursor = m.offset + m.length;
  }
  return result;
}
