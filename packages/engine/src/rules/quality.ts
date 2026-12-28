/**
 * Qualité mesurée des règles, GÉNÉRÉE par le banc de fiabilité (`npm run bench:quality`).
 * Ne pas modifier à la main : relancer le banc. La vérification continue échoue si ce fichier ne
 * correspond plus aux mesures (`npm run bench:check`).
 *
 * Seuils : plus de 1 fausse(s) alerte(s) pour 10 000 mots de texte propre (au moins 3) → niveau
 * exigeant ; « Tout corriger » qui modifie du texte propre plus de 0.5 fois pour 10 000 mots (au moins
 * 2) → un clic est demandé. Corpus : 813272 mots.
 *
 * Clés : identifiant de règle, ou « règle/sous-identifiant ».
 */
export const QUALITY_VERSION = '14dd4b106cb8470418183008918c';

/**
 * Trop de fausses alertes sur du texte correct : ces alertes ne sortent qu'au niveau « exigeant »
 * (ou si la règle est explicitement activée).
 */
export const DEMOTED: ReadonlySet<string> = new Set<string>([
  'ELLIPSIS',
  'FR_HOMOPHONES/A_MAJUSCULE',
  'FR_SPELLING_RULE/ACCENT_MAJUSCULE',
  'FR_SPELLING_RULE/INCONNU',
  'FR_SPELLING_RULE/NOM_PROPRE',
  'FR_TYPOGRAPHIE/ESPACE_UNITE',
  'STYLE_REPEATED_WORD',
  'TOO_LONG_SENTENCE',
  'UNPAIRED_BRACKETS',
  'UPPERCASE_SENTENCE_START',
]);

/** Alertes que « Tout corriger » ne doit pas appliquer : elles demandent un clic. */
export const NO_AUTOFIX: ReadonlySet<string> = new Set<string>([
  'FR_ACCORD_LEXIQUE/INFINITIF',
  'FR_ORDINAUX/IEME',
]);

export function qualityKey(rule: string, subId?: string): string {
  return subId ? `${rule}/${subId}` : rule;
}

export const isDemoted = (rule: string, subId?: string): boolean => DEMOTED.has(rule) || (subId !== undefined && DEMOTED.has(qualityKey(rule, subId)));
export const isNoAutofix = (rule: string, subId?: string): boolean => NO_AUTOFIX.has(rule) || (subId !== undefined && NO_AUTOFIX.has(qualityKey(rule, subId)));
