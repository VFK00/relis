import { Engine } from '../src/index.ts';
import { fileDictionaryProvider } from '../src/node.ts';
import type { CheckOptions, Match } from '../src/types.ts';

/** Moteur sans la couche de qualité mesurée : les tests de règles ne dépendent pas du banc (voir quality.test.ts). */
export const engine = new Engine({ dictionaries: fileDictionaryProvider(), applyQuality: false });

export async function check(text: string, language = 'fr-FR', extra: Partial<CheckOptions> = {}): Promise<Match[]> {
  const response = await engine.check({ text, language, ...extra });
  return response.matches;
}

export function covered(text: string, match: Match): string {
  return text.slice(match.offset, match.offset + match.length);
}

export function byRule(matches: Match[], ruleId: string): Match[] {
  return matches.filter((m) => m.rule.id === ruleId);
}
