import { STOPWORD_SETS } from './data/stopwords.ts';
import type { BaseLanguage } from './languages.ts';

export interface Detection {
  base: BaseLanguage;
  confidence: number;
  /** Langue reconnue mais non prise en charge (portugais, italien) : ne pas lui appliquer un correcteur étranger. */
  unsupported?: 'pt' | 'it';
}

/**
 * Mots très caractéristiques (salutations, pronoms, verbes courants) : ils départagent les textes
 * courts (« Bonjour », « I am tired », « Danke ») où les mots-outils ne suffisent pas.
 */
const LEXICON: Record<BaseLanguage | 'pt' | 'it', readonly string[]> = {
  fr: ['bonjour', 'bonsoir', 'salut', 'merci', 'oui', 'je', 'suis', "c'est", 'très', 'aujourd', "aujourd'hui", 'beaucoup', 'avec', 'mais', 'nous', 'vous', 'être', 'fait', 'bien', 'aussi'],
  en: ['i', 'am', "i'm", 'hello', 'hi', 'thanks', 'thank', 'yes', 'the', 'you', 'is', 'are', 'was', 'my', 'it', "it's", "don't", 'tired', 'good', 'please', 'what', 'with'],
  es: ['hola', 'gracias', 'estoy', 'soy', 'está', 'buenos', 'días', 'qué', 'cómo', 'sí', 'muy', 'por', 'favor', 'cansado', 'pero', 'también', 'usted', 'el', 'los'],
  de: ['danke', 'hallo', 'ich', 'bin', 'nicht', 'und', 'guten', 'tag', 'ist', 'das', 'bitte', 'ja', 'schön', 'müde', 'sehr', 'auch', 'wir', 'ein'],
  pt: ['olá', 'obrigado', 'obrigada', 'não', 'você', 'muito', 'são', 'estou', 'cansado', 'também', 'mas', 'uma', 'um', 'isso', 'então', 'bom', 'dia', 'eu', 'é'],
  it: ['ciao', 'grazie', 'buongiorno', 'sono', 'è', 'non', 'che', 'molto', 'della', 'stanco', 'anche', 'questo', 'gli', 'perché', 'io', 'sei', 'una', 'il', 'di'],
};
const LEXICON_SETS = Object.fromEntries(Object.entries(LEXICON).map(([k, v]) => [k, new Set(v)])) as Record<keyof typeof LEXICON, Set<string>>;

const FEATURES: Record<BaseLanguage, Array<[RegExp, number]>> = {
  fr: [
    [/[éèêàùçâîôûœë]/g, 0.6],
    [/\b(?:[ldjmnstc]|qu)['’]\p{L}/gu, 1.2],
    [/\b(?:est-ce|aujourd|peut-être|très)\b/g, 1],
  ],
  en: [
    [/\b\p{L}+['’](?:s|t|re|ve|ll|d|m)\b/gu, 1],
    [/\bth\p{L}+/gu, 0.4],
    [/\b\p{L}+(?:ing|ly)\b/gu, 0.3],
  ],
  es: [
    [/[ñ¿¡]/g, 2],
    [/[áíóú]/g, 0.6],
    [/\b\p{L}+(?:ción|ciones|mente)\b/gu, 0.8],
  ],
  de: [
    [/[äöüß]/g, 1.2],
    [/\b\p{L}+(?:ung|keit|heit|lich|schaft)\b/gu, 0.8],
    [/\bsch\p{L}*/gu, 0.4],
  ],
};

/**
 * Détection légère (mots-outils + traits orthographiques). Suffisante pour choisir entre les
 * langues prises en charge ; renvoie `null` si le texte ne contient aucun indice.
 */
export function detectLanguage(text: string): Detection | null {
  // NFC : « é » décomposé (e + accent combinant) doit compter comme « é ».
  const sample = (text.length > 5000 ? text.slice(0, 5000) : text).normalize('NFC');
  const lowerText = sample.toLowerCase();
  const words = lowerText.match(/\p{L}+(?:['’]\p{L}+)?/gu) ?? [];
  if (words.length === 0) return null;
  const scores: Record<BaseLanguage, number> = { fr: 0, en: 0, es: 0, de: 0 };
  const other = { pt: 0, it: 0 };
  for (const word of words) {
    for (const base of Object.keys(scores) as BaseLanguage[]) {
      if (STOPWORD_SETS[base].has(word)) scores[base] += 1;
      if (LEXICON_SETS[base].has(word)) scores[base] += 1.5;
    }
    for (const lang of ['pt', 'it'] as const) if (LEXICON_SETS[lang].has(word)) other[lang] += 1.5;
  }
  for (const base of Object.keys(scores) as BaseLanguage[]) {
    for (const [re, weight] of FEATURES[base]) {
      re.lastIndex = 0;
      scores[base] += (lowerText.match(re)?.length ?? 0) * weight;
    }
  }
  // Traits propres au portugais et à l'italien (ã, õ, ção ; -zione, gli, è isolé).
  other.pt += (lowerText.match(/[ãõ]|ção\b|ções\b/g)?.length ?? 0) * 1.5;
  other.it += (lowerText.match(/\b\p{L}+(?:zione|zioni)\b|\bgli\b|\bè\b/gu)?.length ?? 0) * 1.2;
  const ranked = (Object.entries(scores) as Array<[BaseLanguage, number]>).sort((a, b) => b[1] - a[1]);
  const [best, second] = ranked;
  const foreign = (Object.entries(other) as Array<['pt' | 'it', number]>).sort((a, b) => b[1] - a[1])[0]!;
  if (foreign[1] > 0 && foreign[1] > (best?.[1] ?? 0) * 1.2) {
    return { base: best && best[1] > 0 ? best[0] : 'en', confidence: 0.05, unsupported: foreign[0] };
  }
  if (!best || best[1] <= 0) return null;
  const total = ranked.reduce((sum, [, s]) => sum + s, 0);
  const margin = best[1] / total;
  const sizeFactor = Math.min(1, words.length / 8);
  const confidence = Math.round(Math.max(0.05, Math.min(0.99, margin * sizeFactor + (second && second[1] === 0 ? 0.1 * sizeFactor : 0))) * 100) / 100;
  return { base: best[0], confidence };
}
