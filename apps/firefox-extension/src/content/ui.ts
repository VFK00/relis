/**
 * Interface injectée : soulignements, pastille et bulle de suggestions.
 * Tout est construit avec createElement/textContent (jamais innerHTML) et positionné via
 * element.style (CSSOM, autorisé par les CSP strictes). Les styles viennent de content.css,
 * injecté par le manifeste (non soumis à la CSP de la page).
 */
import { GROUP_LABELS, issueGroup, isSpellingMatch, suggestionLead, type Match } from '@relis/engine/client';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Deux calques :
 * - « page » (position absolute, ancré au document) : les soulignements suivent le défilement de
 *   la page sans attendre de repeinture - indispensable avec le défilement asynchrone de Gecko (APZ),
 *   où un calque fixe recalculé à l'événement scroll « flotte » d'une image ;
 * - « fixed » : champs situés dans un conteneur fixe/collant (fenêtre de rédaction Gmail, chat…).
 * L'origine réelle de chaque calque est mesurée (html transformé, marges, zoom CSS…).
 */
export type LayerKind = 'page' | 'fixed';
const roots: Partial<Record<LayerKind, HTMLDivElement>> = {};

export function overlayRoot(kind: LayerKind = 'fixed'): HTMLDivElement {
  const existing = roots[kind];
  if (existing && existing.isConnected) return existing;
  const root = el('div', `relis-root relis-root-${kind}`);
  root.setAttribute('data-relis', 'root');
  document.documentElement.appendChild(root);
  roots[kind] = root;
  return root;
}

/** Coordonnées (fenêtre) du coin supérieur gauche du calque. */
export function rootOrigin(kind: LayerKind): { x: number; y: number } {
  const rect = overlayRoot(kind).getBoundingClientRect();
  return { x: rect.left, y: rect.top };
}

const INVISIBLE: Record<string, string> = { ' ': '␣', ' ': '⍽', ' ': '⍽' };

/** Libellé lisible d'une suggestion (espaces spéciales rendues visibles). */
export function visibleLabel(value: string): string {
  if (value === '') return '(supprimer)';
  if (value.trim() && !/[  ]/.test(value)) return value;
  return [...value].map((c) => INVISIBLE[c] ?? c).join('');
}

export interface CardActions {
  onApply(value: string): void;
  onIgnore(): void;
  onAddWord(): void;
  onDisableRule(): void;
}

export function matchCard(match: Match, text: string, actions: CardActions, compact = false): HTMLElement {
  const group = issueGroup(match);
  const card = el('div', `relis-card relis-g-${group}`);
  const head = el('div', 'relis-card-head');
  head.append(el('span', 'relis-title', match.shortMessage || match.rule.category.name || GROUP_LABELS[group]));
  head.append(el('span', 'relis-group', GROUP_LABELS[group]));
  card.append(head);
  if (!compact) card.append(el('p', 'relis-message', match.message));
  else {
    const original = text.slice(match.offset, match.offset + match.length);
    const line = el('p', 'relis-context');
    // Passage sans lettre (« , », espace) : on le situe avec le mot qui précède.
    const lead = suggestionLead(text, match, original);
    if (lead) line.append(el('span', 'relis-context-lead', lead));
    line.append(el('mark', 'relis-orig', original.length > 40 ? `${original.slice(0, 40)}…` : original));
    card.append(line);
  }
  if (match.replacements.length) {
    const list = el('div', 'relis-replacements');
    for (const replacement of match.replacements.slice(0, 5)) {
      const button = el('button', 'relis-btn relis-btn-primary');
      // Suggestion faite seulement de ponctuation : on la situe avec le mot qui précède (« équestre, »).
      const lead = suggestionLead(text, match, replacement.value);
      if (lead) button.append(el('span', 'relis-lead', lead));
      button.append(visibleLabel(replacement.value));
      button.type = 'button';
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        actions.onApply(replacement.value);
      });
      list.append(button);
    }
    card.append(list);
  }
  if (!compact) {
    const footer = el('div', 'relis-actions');
    const add = (label: string, handler: () => void, title?: string) => {
      const button = el('button', 'relis-link', label);
      button.type = 'button';
      if (title) button.title = title;
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        handler();
      });
      footer.append(button);
    };
    add('Ignorer', actions.onIgnore);
    if (isSpellingMatch(match)) add('Ajouter au dictionnaire', actions.onAddWord);
    else add('Désactiver la règle', actions.onDisableRule, match.rule.description);
    card.append(footer);
  }
  return card;
}

/** Empêche la bulle de voler le focus au champ (sinon la sélection est perdue). */
export function keepFocus(node: HTMLElement): void {
  node.addEventListener('mousedown', (event) => event.preventDefault());
}

/** Positionne une bulle près d'un rectangle (coordonnées fenêtre), dans le repère de son calque. */
export function positionNear(node: HTMLElement, anchor: DOMRect, kind: LayerKind, width = 340, preferAbove = false): void {
  const margin = 8;
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const origin = rootOrigin(kind);
  const actualWidth = Math.min(width, viewportWidth - 2 * margin);
  const left = Math.max(margin, Math.min(anchor.left, viewportWidth - actualWidth - margin));
  node.style.left = `${left - origin.x}px`;
  node.style.width = `${actualWidth}px`;
  node.style.top = `${anchor.bottom + 6 - origin.y}px`;
  requestAnimationFrame(() => {
    const height = node.getBoundingClientRect().height;
    const fitsBelow = anchor.bottom + 6 + height <= viewportHeight - margin;
    const fitsAbove = anchor.top - height - 6 >= margin;
    if ((preferAbove && fitsAbove) || (!fitsBelow && fitsAbove)) node.style.top = `${anchor.top - height - 6 - origin.y}px`;
  });
}
