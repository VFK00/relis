/**
 * Adaptateurs de champs : lecture du texte, géométrie des passages (offsets UTF-16) et
 * application d'une correction qui déclenche les événements natifs attendus par React, Vue,
 * ProseMirror, Lexical…
 *
 * Toutes les géométries renvoyées sont en COORDONNÉES DE LA FENÊTRE (comme getClientRects) ;
 * la conversion vers le repère de l'overlay est faite par l'appelant.
 */

export interface FieldAdapter {
  readonly element: HTMLElement;
  readonly contentEditable: boolean;
  getText(): string;
  /** Rectangles (coordonnées de la fenêtre) couvrant [offset, offset+length[. */
  rangeRects(offset: number, length: number): DOMRect[];
  /** Plusieurs mesures d'affilée avec une seule préparation (miroir synchronisé une fois). */
  measureBatch?<T>(fn: () => T): T;
  replace(offset: number, length: number, value: string): void;
  /** Position du curseur si la sélection est vide. */
  caretOffset(): number | null;
  dispose(): void;
}

/** Place un élément de l'overlay en coordonnées de fenêtre, quel que soit son conteneur. */
export type ViewportOrigin = () => { x: number; y: number };

const MIRRORED_PROPERTIES = [
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderStyle',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'fontSizeAdjust', 'lineHeight', 'fontFamily', 'fontFeatureSettings', 'fontKerning', 'fontVariationSettings',
  'textAlign', 'textTransform', 'textIndent', 'letterSpacing', 'wordSpacing', 'tabSize', 'direction', 'writingMode', 'textRendering',
] as const;

function dispatchInput(element: HTMLElement, value: string): void {
  element.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: false, inputType: 'insertReplacementText', data: value }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

/** execCommand garde l'historique Ctrl+Z et émet beforeinput/input natifs (Gecko ≥ 87, Chromium). */
function tryExecInsert(value: string): boolean {
  try {
    return document.execCommand('insertText', false, value);
  } catch {
    return false;
  }
}

const px = (value: string): number => parseFloat(value) || 0;

export class TextControlAdapter implements FieldAdapter {
  readonly contentEditable = false;
  private readonly mirror: HTMLDivElement;
  private readonly textNode: Text;

  constructor(
    readonly element: HTMLTextAreaElement | HTMLInputElement,
    mirrorHost: HTMLElement,
    private readonly origin: ViewportOrigin,
  ) {
    this.mirror = document.createElement('div');
    this.mirror.className = 'relis-mirror';
    this.textNode = document.createTextNode('');
    this.mirror.appendChild(this.textNode);
    mirrorHost.appendChild(this.mirror);
  }

  getText(): string {
    return this.element.value;
  }

  /**
   * Copie la géométrie du champ dans un miroir invisible.
   * - taille en pixels de mise en page (offsetWidth) + échelle si le champ est transformé/zoomé ;
   * - compensation de la barre de défilement (barres « classiques » de Firefox sous Linux/Windows) ;
   * - retour à la ligne repris du style calculé (pre-wrap par défaut pour un textarea).
   */
  private syncMirror(): void {
    const element = this.element;
    const style = getComputedStyle(element);
    const target = this.mirror.style;
    for (const property of MIRRORED_PROPERTIES) target[property] = style[property];
    const rect = element.getBoundingClientRect();
    const isInput = element instanceof HTMLInputElement;
    const layoutWidth = element.offsetWidth || rect.width;
    const layoutHeight = element.offsetHeight || rect.height;
    const scaleX = layoutWidth ? rect.width / layoutWidth : 1;
    const scaleY = layoutHeight ? rect.height / layoutHeight : 1;
    const borderX = px(style.borderLeftWidth) + px(style.borderRightWidth);
    const borderY = px(style.borderTopWidth) + px(style.borderBottomWidth);
    const scrollbarX = Math.max(0, layoutWidth - element.clientWidth - borderX);
    const scrollbarY = Math.max(0, layoutHeight - element.clientHeight - borderY);
    const origin = this.origin();
    target.boxSizing = 'border-box';
    target.position = 'absolute';
    target.left = `${rect.left - origin.x}px`;
    target.top = `${rect.top - origin.y}px`;
    target.width = `${layoutWidth}px`;
    target.height = `${layoutHeight}px`;
    target.paddingRight = `${px(style.paddingRight) + (isInput ? 0 : scrollbarX)}px`;
    target.paddingBottom = `${px(style.paddingBottom) + (isInput ? 0 : scrollbarY)}px`;
    target.transformOrigin = '0 0';
    target.transform = Math.abs(scaleX - 1) > 0.005 || Math.abs(scaleY - 1) > 0.005 ? `scale(${scaleX}, ${scaleY})` : '';
    target.overflow = 'hidden';
    target.whiteSpace = isInput ? 'pre' : style.whiteSpace || 'pre-wrap';
    target.overflowWrap = isInput ? 'normal' : style.overflowWrap || 'break-word';
    target.wordBreak = style.wordBreak;
    if (isInput) {
      // Une seule ligne, centrée verticalement comme dans un <input> (Gecko et Chromium).
      const inner = layoutHeight - px(style.paddingTop) - px(style.paddingBottom) - borderY;
      target.lineHeight = `${Math.max(inner, 0)}px`;
    }
    const value = element.value + (isInput ? '' : '​');
    if (this.textNode.data !== value) this.textNode.data = value;
    this.mirror.scrollTop = element.scrollTop;
    this.mirror.scrollLeft = element.scrollLeft;
  }

  private batching = false;

  /**
   * Le miroir n'est synchronisé qu'une fois pour toutes les alertes d'un rendu. Avant, chaque
   * alerte le resynchronisait : 300 alertes = 300 recalculs de mise en page à chaque touche.
   */
  measureBatch<T>(fn: () => T): T {
    this.syncMirror();
    this.batching = true;
    try {
      return fn();
    } finally {
      this.batching = false;
    }
  }

  rangeRects(offset: number, length: number): DOMRect[] {
    if (!this.batching) this.syncMirror();
    const max = this.textNode.data.length;
    const range = document.createRange();
    range.setStart(this.textNode, Math.min(offset, max));
    range.setEnd(this.textNode, Math.min(offset + length, max));
    return [...range.getClientRects()];
  }

  replace(offset: number, length: number, value: string): void {
    const element = this.element;
    element.focus({ preventScroll: true });
    element.setSelectionRange(offset, offset + length);
    const expected = element.value.slice(0, offset) + value + element.value.slice(offset + length);
    if (tryExecInsert(value) && element.value === expected) return;
    // Repli : setter natif (contourne la surcouche de React) + événements input/change.
    // Dans un content script Firefox, le prototype est vu à travers les « Xray vision » : le setter
    // appelé est bien celui du DOM, pas une éventuelle redéfinition de la page.
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (setter) setter.call(element, expected);
    else element.value = expected;
    element.setSelectionRange(offset + value.length, offset + value.length);
    dispatchInput(element, value);
  }

  caretOffset(): number | null {
    const { selectionStart, selectionEnd } = this.element;
    return selectionStart !== null && selectionStart === selectionEnd ? selectionStart : null;
  }

  dispose(): void {
    this.mirror.remove();
  }
}

const BLOCKS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TR', 'UL']);
const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME', 'HEAD', 'TITLE']);

interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

/** Sélection du document… ou de la racine fantôme (Chromium cache les nœuds du Shadow DOM). */
function selectionFor(element: HTMLElement): Selection | null {
  const root = element.getRootNode() as Document | (ShadowRoot & { getSelection?: () => Selection | null });
  if ('getSelection' in root && typeof root.getSelection === 'function' && root !== document) {
    const selection = root.getSelection();
    if (selection) return selection;
  }
  return window.getSelection();
}

/**
 * Éditeurs riches (contenteditable, designMode) : le texte est reconstruit à partir des nœuds
 * texte, avec un « \n » virtuel aux frontières de blocs et aux <br>. Chaque offset se reconvertit
 * en (nœud, position).
 */
export class ContentEditableAdapter implements FieldAdapter {
  readonly contentEditable = true;
  private segments: TextSegment[] = [];
  private text = '';

  constructor(readonly element: HTMLElement) {}

  private build(): void {
    const segments: TextSegment[] = [];
    let text = '';
    const newline = () => {
      if (text && !text.endsWith('\n')) text += '\n';
    };
    const walk = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const data = (node as Text).data;
        if (data) {
          segments.push({ node: node as Text, start: text.length, end: text.length + data.length });
          text += data;
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as HTMLElement;
      const tag = element.tagName.toUpperCase();
      if (SKIP.has(tag) || element.getAttribute('contenteditable') === 'false' || element.getAttribute('aria-hidden') === 'true') return;
      if (tag === 'BR') {
        text += '\n';
        return;
      }
      const block = BLOCKS.has(tag);
      if (block && element !== this.element) newline();
      for (const child of element.childNodes) walk(child);
      if (block && element !== this.element) newline();
    };
    walk(this.element);
    this.segments = segments;
    this.text = text;
  }

  getText(): string {
    this.build();
    return this.text;
  }

  private locate(offset: number, preferNext: boolean): { node: Text; offset: number } | null {
    let candidate: { node: Text; offset: number } | null = null;
    for (const segment of this.segments) {
      if (offset >= segment.start && offset <= segment.end) {
        candidate = { node: segment.node, offset: offset - segment.start };
        if (!(preferNext && offset === segment.end)) return candidate;
      } else if (offset < segment.start) {
        return candidate ?? { node: segment.node, offset: 0 };
      }
    }
    return candidate;
  }

  private range(offset: number, length: number): Range | null {
    if (!this.segments.length || !this.segments[0]!.node.isConnected) this.build();
    const start = this.locate(offset, true);
    const end = this.locate(offset + length, false);
    if (!start || !end) return null;
    const range = document.createRange();
    try {
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
    } catch {
      return null;
    }
    return range;
  }

  rangeRects(offset: number, length: number): DOMRect[] {
    const range = this.range(offset, length);
    return range ? [...range.getClientRects()] : [];
  }

  /**
   * Ordre d'essai :
   * 1. execCommand('insertText') — chemin natif (beforeinput + input, Ctrl+Z) ; s'il renvoie true,
   *    on NE rejoue PAS de repli : les éditeurs à modèle (Lexical, ProseMirror, Slate) peuvent
   *    appliquer la modification de façon asynchrone et un second ajout doublerait le texte ;
   * 2. beforeinput synthétique (insertReplacementText) : certains éditeurs l'interceptent ;
   * 3. modification directe du DOM + événement input (contenteditable « simple »).
   */
  replace(offset: number, length: number, value: string): void {
    this.build();
    // On ne remplace que ce qui change (« aller » → « allé » : « er » → « é »). Remplacer tout le
    // contenu d'un élément de mise en forme le vide : Gecko le supprime puis « normalise » les
    // espaces voisines, et l'espace qui suivait </b> disparaît.
    const current = this.text.slice(offset, offset + length);
    let head = 0;
    while (head < current.length && head < value.length && current[head] === value[head]) head++;
    let tail = 0;
    while (tail < current.length - head && tail < value.length - head && current[current.length - 1 - tail] === value[value.length - 1 - tail]) tail++;
    if (head > 0 && /[\uD800-\uDBFF]/.test(current[head - 1]!)) head--; // ne pas couper une paire de substitution
    if (tail > 0 && /[\uDC00-\uDFFF]/.test(current[current.length - tail]!)) tail--;
    offset += head;
    length = current.length - head - tail;
    value = value.slice(head, value.length - tail);
    if (length === 0 && value === '') return;
    const range = this.range(offset, length);
    if (!range) return;
    this.element.focus({ preventScroll: true });
    const selection = selectionFor(this.element);
    selection?.removeAllRanges();
    selection?.addRange(range);
    if (tryExecInsert(value)) return;
    const before = new InputEvent('beforeinput', { bubbles: true, cancelable: true, composed: true, inputType: 'insertReplacementText', data: value });
    if (!this.element.dispatchEvent(before)) return; // l'éditeur a pris la main
    range.deleteContents();
    if (value) range.insertNode(document.createTextNode(value));
    this.element.normalize();
    dispatchInput(this.element, value);
  }

  caretOffset(): number | null {
    const selection = selectionFor(this.element);
    const anchor = selection?.anchorNode;
    if (!selection || !selection.isCollapsed || !anchor || !this.element.contains(anchor)) return null;
    this.build();
    if (anchor.nodeType === Node.TEXT_NODE) {
      const segment = this.segments.find((s) => s.node === anchor);
      if (segment) return segment.start + selection.anchorOffset;
    }
    // Gecko place souvent le curseur sur un élément (fin de ligne, après un <br>, bloc vide) :
    // on situe le point par rapport aux nœuds texte.
    const caret = document.createRange();
    try {
      caret.setStart(anchor, selection.anchorOffset);
    } catch {
      return null;
    }
    caret.collapse(true);
    for (const segment of this.segments) {
      if (caret.comparePoint(segment.node, 0) >= 0) return segment.start;
      if (caret.comparePoint(segment.node, segment.node.length) >= 0) return segment.start + segment.node.length;
    }
    return this.text.length;
  }

  dispose(): void {}
}
