import { categoryName, type LanguageDef } from '../languages.ts';
import type { RuleDescriptor } from '../types.ts';
import { ENGLISH_RULES } from './en.ts';
import { GERMAN_RULES, SPANISH_RULES } from './es-de.ts';
import { FRENCH_RULES } from './fr.ts';
import { GENERIC_RULES } from './generic.ts';
import { createSpellingRule } from './spelling.ts';
import { isDemoted } from './quality.ts';
import { describe, type Rule } from './types.ts';

/**
 * Registre des règles. Pour ajouter une règle : créer un objet `Rule` (voir rules/types.ts) et
 * l'ajouter à la liste de sa langue, puis incrémenter RULES_VERSION (invalide le cache).
 */
export const RULES_VERSION = '2026.12.1';

const LANGUAGE_RULES = {
  fr: FRENCH_RULES,
  en: ENGLISH_RULES,
  es: SPANISH_RULES,
  de: GERMAN_RULES,
} as const;

const cache = new Map<string, Rule[]>();

/** Toutes les règles applicables à une langue (orthographe en premier). */
export function rulesFor(language: LanguageDef): Rule[] {
  const cached = cache.get(language.longCode);
  if (cached) return cached;
  const rules = [createSpellingRule(language), ...GENERIC_RULES, ...LANGUAGE_RULES[language.base]].filter(
    (rule) => rule.languages === '*' || rule.languages.includes(language.base),
  );
  cache.set(language.longCode, rules);
  return rules;
}

export function ruleDescriptors(language: LanguageDef): RuleDescriptor[] {
  return rulesFor(language).map((rule) => ({
    id: rule.id,
    description: describe(rule, language.base),
    category: { id: rule.category, name: categoryName(rule.category, language.base) },
    issueType: rule.issueType,
    picky: Boolean(rule.picky) || isDemoted(rule.id),
    defaultOn: !rule.picky && !rule.defaultOff && !isDemoted(rule.id),
  }));
}

export type { Rule, RuleContext, RuleHit } from './types.ts';
