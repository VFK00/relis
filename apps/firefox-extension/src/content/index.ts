/**
 * Content script : détecte les champs éditables (y compris dans le Shadow DOM, les iframes
 * about:blank/designMode et les applications monopages), les fait vérifier par le script
 * d'arrière-plan et affiche soulignements, pastille et bulle.
 *
 * Zéro latence de frappe : l'événement input ne fait qu'un recalage arithmétique des alertes ;
 * le dessin est reporté à la prochaine image (requestAnimationFrame) et l'analyse part après
 * 350 ms sans frappe, hors de la page (script d'arrière-plan → Web Worker ou serveur).
 */
import { diffRange, ignoreKey, isConfidentMatch, issueGroup, matchedText, shiftMatches, type Match } from '@relis/engine/client';
import type { CheckReply, RequestMessage } from '../shared/messages.ts';
import { getSettings, isDomainDisabled, onSettingsChanged, updateSettings, type ExtensionSettings } from '../shared/settings.ts';
import { ContentEditableAdapter, TextControlAdapter, type FieldAdapter } from './fields.ts';
import { el, keepFocus, matchCard, overlayRoot, positionNear, rootOrigin, type LayerKind } from './ui.ts';

const DEBOUNCE_MS = 350;
const MAX_LENGTH = 20_000;
const MIN_WIDTH = 60;
const MIN_HEIGHT = 18;
const TEXT_INPUT_TYPES = new Set(['text', '']);
const POSITION_POLL_MS = 400;

let settings: ExtensionSettings | null = null;
let active = false;
let nextFieldId = 1;
const controllers = new Map<HTMLElement, FieldController>();
const ignored = new Set<string>();

/* ------------------------------------------------------------------------------------------ */
/* Utilitaires DOM (Shadow DOM, conteneurs fixes, rognage)                                     */
/* ------------------------------------------------------------------------------------------ */
function parentAcrossShadow(node: Element): Element | null {
  if (node.parentElement) return node.parentElement;
  const root = node.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

function closestAcrossShadow(node: Element, selector: string): Element | null {
  let current: Element | null = node;
  while (current) {
    const found = current.closest(selector);
    if (found) return found;
    const root = current.getRootNode();
    current = root instanceof ShadowRoot ? root.host : null;
  }
  return null;
}

/** Le champ est-il dans un conteneur fixe ou collant (il ne suit pas le défilement de la page) ? */
function inFixedContext(element: Element): boolean {
  for (let node: Element | null = element, depth = 0; node && depth < 40; node = parentAcrossShadow(node), depth++) {
    const position = getComputedStyle(node).position;
    if (position === 'fixed' || position === 'sticky') return true;
  }
  return false;
}

/** Zone réellement visible du champ : intersection avec ses ancêtres qui rognent (overflow). */
function visibleClip(element: HTMLElement): DOMRect | null {
  const rect = element.getBoundingClientRect();
  let left = rect.left;
  let top = rect.top;
  let right = rect.right;
  let bottom = rect.bottom;
  for (let node = parentAcrossShadow(element), depth = 0; node && node !== document.documentElement && depth < 40; node = parentAcrossShadow(node), depth++) {
    const style = getComputedStyle(node);
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
      const box = node.getBoundingClientRect();
      left = Math.max(left, box.left);
      top = Math.max(top, box.top);
      right = Math.min(right, box.right);
      bottom = Math.min(bottom, box.bottom);
    }
    if (style.position === 'fixed') break;
  }
  if (right - left < 1 || bottom - top < 1) return null;
  return new DOMRect(left, top, right - left, bottom - top);
}

/** Alertes corrigeables d'un coup : moteur confiant dans la première suggestion, sans chevauchement. */
function fixableMatches(matches: Match[]): Match[] {
  const result: Match[] = [];
  let cursor = -1;
  for (const m of [...matches].sort((a, b) => a.offset - b.offset || a.length - b.length)) {
    if (!isConfidentMatch(m) || m.offset < cursor) continue;
    result.push(m);
    cursor = m.offset + m.length;
  }
  return result;
}

/** Zone de contenu (sans bordures) d'un champ texte, en coordonnées fenêtre. */
function contentRect(element: HTMLElement): DOMRect {
  const rect = element.getBoundingClientRect();
  if (!(element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement)) return rect;
  const style = getComputedStyle(element);
  const scale = element.offsetWidth ? rect.width / element.offsetWidth : 1;
  const left = rect.left + (parseFloat(style.borderLeftWidth) || 0) * scale;
  const top = rect.top + (parseFloat(style.borderTopWidth) || 0) * scale;
  return new DOMRect(left, top, element.clientWidth * scale, element.clientHeight * scale);
}

function intersect(a: DOMRect, b: DOMRect | null): DOMRect | null {
  if (!b) return null;
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right);
  const bottom = Math.min(a.bottom, b.bottom);
  return right > left && bottom > top ? new DOMRect(left, top, right - left, bottom - top) : null;
}

/** Élément actif réel, en descendant dans les racines fantômes ouvertes. */
function deepActiveElement(): Element | null {
  let current: Element | null = document.activeElement;
  while (current?.shadowRoot?.activeElement) current = current.shadowRoot.activeElement;
  return current;
}

/** Nom d'hôte de l'onglet (et non de l'iframe) pour « Désactiver sur ce site ». */
function topHostname(): string {
  try {
    if (window.top && window.top !== window && window.top.location.hostname) return window.top.location.hostname;
  } catch {
    /* iframe d'une autre origine */
  }
  if (location.hostname) return location.hostname;
  try {
    return new URL(document.referrer).hostname;
  } catch {
    return '';
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Éligibilité des champs                                                                      */
/* ------------------------------------------------------------------------------------------ */
function isEligible(element: Element): element is HTMLElement {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  if (element.closest('[data-relis="root"]')) return false;
  // Opt-out explicite de la page (y compris les conventions d'autres correcteurs).
  if (closestAcrossShadow(element, '[data-relis="off"], [data-gramm="false"], [data-lt-active="false"]')) return false;
  if (element.getAttribute('spellcheck') === 'false') return false; // éditeurs de code, champs techniques
  if (element instanceof HTMLTextAreaElement) {
    if (element.readOnly || element.disabled) return false;
  } else if (element instanceof HTMLInputElement) {
    const type = (element.getAttribute('type') ?? '').toLowerCase();
    if (!TEXT_INPUT_TYPES.has(type) || element.readOnly || element.disabled) return false;
  } else if (!(settings?.checkContentEditable && element.isContentEditable)) {
    return false;
  }
  const rect = element.getBoundingClientRect();
  return rect.width >= MIN_WIDTH && rect.height >= MIN_HEIGHT;
}

/** Hôte d'édition : la racine contenteditable (ou <body> en designMode : TinyMCE, CKEditor 4). */
function editingHost(element: Element): HTMLElement | null {
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) return element;
  if (!(element instanceof HTMLElement) || !element.isContentEditable) return null;
  let current: HTMLElement = element;
  while (current.parentElement?.isContentEditable && current.parentElement !== document.documentElement) current = current.parentElement;
  if (current === document.documentElement) return document.body;
  return current;
}

/* ------------------------------------------------------------------------------------------ */
/* Contrôleur par champ                                                                        */
/* ------------------------------------------------------------------------------------------ */
class FieldController {
  readonly key = `f${nextFieldId++}`;
  private readonly adapter: FieldAdapter;
  private readonly layer: HTMLDivElement;
  private readonly badge: HTMLDivElement;
  private kind: LayerKind;
  private popover: HTMLDivElement | null = null;
  private matches: Match[] = [];
  private text = '';
  private checkedText: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sequence = 0;
  private checking = false;
  private failed = false;
  /** Texte au-delà de MAX_LENGTH : non vérifié (et surtout pas « aucune erreur »). */
  private tooLong = false;
  private version = 0;
  private lastSignature = '';
  private lastKindCheck = 0;
  private readonly resizeObserver: ResizeObserver;
  private readonly listeners: Array<[EventTarget, string, EventListener]> = [];

  constructor(readonly element: HTMLElement) {
    this.kind = inFixedContext(element) ? 'fixed' : 'page';
    this.lastKindCheck = Date.now();
    // Le miroir vit toujours dans le calque fixe : ses rectangles sont directement en coordonnées fenêtre.
    this.adapter =
      element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement
        ? new TextControlAdapter(element, overlayRoot('fixed'), () => rootOrigin('fixed'))
        : new ContentEditableAdapter(element);
    this.text = this.adapter.getText();
    this.layer = el('div', 'relis-layer');
    this.badge = el('div', 'relis-badge');
    this.badge.setAttribute('role', 'button');
    this.badge.title = 'Relis - cliquer pour voir les suggestions';
    keepFocus(this.badge);
    this.badge.addEventListener('click', (event) => {
      event.stopPropagation();
      this.togglePopoverList();
    });
    overlayRoot(this.kind).append(this.layer, this.badge);
    this.on(element, 'input', (event) => this.onInput(event as InputEvent));
    this.on(element, 'focus', () => this.engage());
    this.on(element, 'mouseup', () => setTimeout(() => this.openAtCaret(), 0));
    this.on(element, 'keydown', (event) => {
      if ((event as KeyboardEvent).key === 'Escape') this.closePopover();
    });
    // Saisie en IME (accents morts, japonais…) : on attend la fin de la composition.
    this.on(element, 'compositionend', () => this.onInput());
    this.on(element, 'blur', () => setTimeout(() => this.requestRender(), 150));
    // Taille, barre de défilement qui apparaît, police chargée… : la géométrie du texte a changé.
    this.resizeObserver = new ResizeObserver(() => this.requestRender(true));
    this.resizeObserver.observe(element);
  }

  private on(target: EventTarget, type: string, listener: EventListener): void {
    target.addEventListener(type, listener);
    this.listeners.push([target, type, listener]);
  }

  get hasAlerts(): boolean {
    return this.matches.length > 0;
  }

  /**
   * La page a changé la valeur sans événement « input » (React qui vide un champ, script) :
   * alertes de l'ancien texte → on recale et on revérifie.
   */
  pollValue(): void {
    if (this.adapter.getText() === this.text) return;
    this.syncText();
    this.closePopover();
    this.requestRender();
    this.schedule(DEBOUNCE_MS);
  }

  /** Le champ est utilisé : on (re)vérifie si besoin et on affiche l'overlay. */
  engage(): void {
    if (this.adapter.getText() !== this.checkedText) this.schedule(0);
    this.requestRender();
  }

  /** Recale les alertes sur le texte actuel (arithmétique pure, aucune mise en page). */
  private syncText(): void {
    const next = this.adapter.getText();
    if (next === this.text) return;
    const change = diffRange(this.text, next);
    this.matches = shiftMatches(this.matches, change.offset, change.removed, change.inserted);
    this.text = next;
    this.version++;
  }

  private onInput(event?: InputEvent): void {
    if (event?.isComposing) return;
    this.syncText();
    if (this.checking) {
      // La requête en cours concerne un texte périmé : on l'annule tout de suite.
      this.sequence++;
      this.checking = false;
      void browser.runtime.sendMessage({ type: 'cancel', fieldKey: this.key } satisfies RequestMessage).catch(() => undefined);
    }
    this.closePopover();
    this.requestRender();
    this.schedule(DEBOUNCE_MS);
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.check(), delay);
  }

  private async check(): Promise<void> {
    const text = this.adapter.getText();
    if (text !== this.text) this.syncText();
    this.tooLong = text.length > MAX_LENGTH;
    if (!text.trim() || this.tooLong) {
      this.matches = [];
      this.checkedText = text;
      this.version++;
      this.requestRender();
      return;
    }
    const sequence = ++this.sequence;
    this.checking = true;
    this.requestRender();
    const message: RequestMessage = { type: 'check', requestId: `${this.key}:${sequence}`, fieldKey: this.key, text, contentEditable: this.adapter.contentEditable };
    let reply: CheckReply;
    try {
      reply = (await browser.runtime.sendMessage(message)) as CheckReply;
    } catch (error) {
      reply = { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    if (sequence !== this.sequence) return; // réponse obsolète
    this.checking = false;
    if (!reply.ok) {
      if (!reply.aborted) this.failed = true;
      this.requestRender();
      return;
    }
    this.failed = false;
    if (this.adapter.getText() !== text) return; // le texte a changé : une autre vérification est programmée
    this.text = text;
    this.checkedText = text;
    this.matches = reply.response.matches;
    this.version++;
    this.requestRender();
  }

  private visibleMatches(): Match[] {
    return this.matches.filter((m) => !ignored.has(ignoreKey(this.text, m)));
  }

  requestRender(force = false): void {
    if (force) this.lastSignature = '';
    scheduleRender(this);
  }

  /** Le conteneur fixe/défilant a pu changer (fenêtre Gmail ouverte en plein écran…). */
  private refreshKind(): void {
    if (Date.now() - this.lastKindCheck < 1000) return;
    this.lastKindCheck = Date.now();
    const kind = inFixedContext(this.element) ? 'fixed' : 'page';
    if (kind === this.kind) return;
    this.kind = kind;
    overlayRoot(kind).append(this.layer, this.badge);
    this.closePopover();
    this.lastSignature = '';
  }

  /**
   * Champ loin de l'écran : on ne le redessine pas maintenant (page à 500 champs : redimensionner
   * la fenêtre gelait jusqu'à 1 s). Il le sera au défilement, qui redemande un rendu à tous.
   * Lecture seule (aucune écriture DOM) : appelée pour tous les champs avant tout rendu.
   */
  isFarOffscreen(): boolean {
    if (!this.element.isConnected) return false;
    const r = this.element.getBoundingClientRect();
    const margin = 400;
    const far = r.bottom < -margin || r.top > window.innerHeight + margin || r.right < -margin || r.left > window.innerWidth + margin;
    if (far) this.lastSignature = '';
    return far && !this.popover;
  }

  /** Redessine soulignements et pastille (au plus une fois par image). */
  render(): void {
    if (!this.element.isConnected) return;
    const focused = deepActiveElement() === this.element || this.element.contains(deepActiveElement());
    const engaged = focused || this.matches.length > 0 || this.checking || this.failed || this.tooLong;
    const clip = engaged ? visibleClip(this.element) : null;
    if (!clip) {
      this.layer.replaceChildren();
      this.badge.style.display = 'none';
      this.lastSignature = '';
      return;
    }
    this.refreshKind();
    const origin = rootOrigin(this.kind);
    const rect = this.element.getBoundingClientRect();
    // clientWidth/clientHeight : une barre de défilement qui apparaît change le retour à la ligne.
    const scroll = `${this.element.scrollTop},${this.element.scrollLeft},${this.element.clientWidth},${this.element.clientHeight}`;
    // Signature dans le repère du calque : un défilement de page n'invalide rien (calque « page »).
    const signature = [rect.left - origin.x, rect.top - origin.y, rect.width, rect.height, clip.left - origin.x, clip.top - origin.y, clip.width, clip.height, scroll, this.version, this.checking, this.failed, this.tooLong, ignored.size, window.devicePixelRatio].join('|');
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;

    const area = intersect(contentRect(this.element), clip);
    const matches = this.visibleMatches();
    const lines: HTMLElement[] = [];
    const measure = <T,>(fn: () => T): T => (this.adapter.measureBatch ? this.adapter.measureBatch(fn) : fn());
    if (area) measure(() => {
      for (const match of matches) {
        for (const r of this.adapter.rangeRects(match.offset, match.length)) {
          const left = Math.max(r.left, area.left);
          const right = Math.min(r.right, area.right);
          // Pas de rabattement vertical : le trait d'une ligne coupée en bas (ou en haut) n'est
          // dessiné que si sa vraie place, sous le mot, est visible. Sinon il atterrirait sous la
          // ligne voisine et désignerait le mauvais mot.
          const bottom = r.bottom;
          if (right - left < 1 || bottom - 2 < area.top || bottom > area.bottom + 1) continue;
          const line = el('div', `relis-underline relis-g-${issueGroup(match)}`);
          line.style.left = `${left - origin.x}px`;
          line.style.top = `${bottom - 2 - origin.y}px`;
          line.style.width = `${Math.max(right - left, 4)}px`;
          lines.push(line);
        }
      }
    });
    this.layer.replaceChildren(...lines);

    // Pastille : coin inférieur droit de la partie visible du champ.
    const count = matches.length;
    this.badge.style.display = '';
    this.badge.style.left = `${clip.right - 26 - origin.x}px`;
    this.badge.style.top = `${clip.bottom - 26 - origin.y}px`;
    this.badge.className = `relis-badge ${this.checking ? 'relis-badge-busy' : this.failed || this.tooLong ? 'relis-badge-error' : count ? `relis-badge-alert relis-g-${issueGroup(matches[0]!)}` : 'relis-badge-ok'}`;
    this.badge.textContent = this.tooLong ? '…' : this.failed ? '!' : count ? String(Math.min(count, 99)) : this.checking ? '' : '✓';
    this.badge.title = this.tooLong
      ? `Relis : texte trop long pour être vérifié (plus de ${MAX_LENGTH.toLocaleString('fr-FR')} caractères)`
      : this.failed
        ? 'Relis : serveur injoignable (voir les options)'
        : count
          ? `Relis : ${count} suggestion${count > 1 ? 's' : ''}`
          : 'Relis : aucune erreur';
  }

  private openAtCaret(): void {
    const caret = this.adapter.caretOffset();
    if (caret === null) return;
    this.syncText();
    const match = this.visibleMatches()
      .filter((m) => caret >= m.offset && caret <= m.offset + m.length)
      .sort((a, b) => a.length - b.length)[0];
    if (!match) return this.closePopover();
    const rects = this.adapter.rangeRects(match.offset, match.length);
    const anchor = rects[rects.length - 1] ?? this.element.getBoundingClientRect();
    this.showPopover([match], anchor, false);
  }

  private togglePopoverList(): void {
    if (this.popover) return this.closePopover();
    const matches = this.visibleMatches();
    if (!matches.length) return;
    this.showPopover(matches, this.badge.getBoundingClientRect(), matches.length > 1);
  }

  private showPopover(matches: Match[], anchor: DOMRect, compact: boolean): void {
    this.closePopover();
    const popover = el('div', 'relis-popover');
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'Suggestions Relis');
    keepFocus(popover);
    if (compact) {
      const head = el('div', 'relis-popover-head');
      head.append(el('div', 'relis-popover-title', `${matches.length} suggestions`));
      const fixable = fixableMatches(matches);
      if (fixable.length >= 1) {
        const all = el('button', 'relis-btn relis-btn-all', `Tout corriger (${fixable.length})`);
        all.setAttribute('type', 'button');
        all.title = 'Applique les corrections sûres (annulable) ; les autres restent à vérifier une par une';
        all.addEventListener('click', (event) => {
          event.stopPropagation();
          this.applyAll();
        });
        head.append(all);
      }
      popover.append(head);
      const open = el('button', 'relis-link relis-open-editor', 'Ouvrir dans l’éditeur Relis ↗');
      open.setAttribute('type', 'button');
      open.addEventListener('click', (event) => {
        event.stopPropagation();
        this.closePopover();
        void browser.runtime.sendMessage({ type: 'openEditor', text: this.adapter.getText() } satisfies RequestMessage).catch(() => undefined);
      });
      popover.append(open);
    }
    for (const match of matches) {
      const card = matchCard(
        match,
        this.text,
        {
          onApply: (value) => this.apply(match, value),
          onIgnore: () => {
            ignored.add(ignoreKey(this.text, match));
            this.closePopover();
            this.requestRender();
          },
          onAddWord: () => void this.addWord(match),
          onDisableRule: () => void this.disableRule(match),
        },
        compact,
      );
      if (compact) {
        card.classList.add('relis-card-clickable');
        card.addEventListener('click', () => {
          const rects = this.adapter.rangeRects(match.offset, match.length);
          this.showPopover([match], rects[rects.length - 1] ?? anchor, false);
        });
      }
      popover.append(card);
    }
    overlayRoot(this.kind).append(popover);
    if (compact) positionNear(popover, new DOMRect(anchor.right - 340, anchor.top, 340, anchor.height), this.kind, 340, true);
    else positionNear(popover, anchor, this.kind);
    this.popover = popover;
  }

  closePopover(): void {
    this.popover?.remove();
    this.popover = null;
  }

  ownsPopover(target: Node): boolean {
    return Boolean(this.popover?.contains(target) || this.badge.contains(target));
  }

  private apply(match: Match, value: string): void {
    this.closePopover();
    this.syncText();
    // L'alerte doit toujours désigner le même passage (le texte a pu changer entre-temps).
    if (!this.matches.includes(match)) return this.schedule(0);
    const before = this.text;
    this.adapter.replace(match.offset, match.length, value);
    // Gecko et Chromium émettent « input » de façon synchrone pendant execCommand : onInput a
    // peut-être déjà recalé les alertes. On ne recale que si ce n'est pas le cas (pas de double décalage).
    if (this.text === before) this.syncText();
    const end = match.offset + value.length;
    this.matches = this.matches.filter((m) => m !== match && !(m.rule.id === match.rule.id && m.offset <= end && m.offset + m.length >= match.offset));
    this.version++;
    this.requestRender();
    this.schedule(DEBOUNCE_MS);
  }

  /**
   * « Tout corriger » : première suggestion de chaque alerte `confident`, de la fin vers le début (les
   * offsets des alertes précédentes restent valables). Chaque remplacement passe par execCommand, donc
   * Ctrl+Z fonctionne aussi ; le bouton « Annuler » restaure tout d'un coup.
   */
  private applyAll(): void {
    this.closePopover();
    this.syncText();
    const fixable = fixableMatches(this.visibleMatches()).sort((a, b) => b.offset - a.offset);
    if (!fixable.length) return;
    const edits: Array<{ offset: number; original: string; value: string }> = [];
    let interrupted = false;
    for (const match of fixable) {
      const value = match.replacements[0]!.value;
      const before = this.text;
      const original = before.slice(match.offset, match.offset + match.length);
      const expected = before.slice(0, match.offset) + value + before.slice(match.offset + match.length);
      this.adapter.replace(match.offset, match.length, value);
      if (this.text === before) this.syncText();
      // Garde-fou : un éditeur riche peut modifier autre chose que le passage (espace avalée…).
      // On s'arrête net plutôt que d'enchaîner des corrections à des positions devenues fausses.
      if (this.adapter.getText() !== expected) {
        this.syncText();
        interrupted = true;
        break;
      }
      edits.push({ offset: match.offset, original, value });
    }
    // Places des corrections dans le texte final : toute alerte qui les touche est périmée
    // (une correction qui n'insère qu'un caractère laisse sinon l'alerte décalée, pas supprimée).
    let shift = 0;
    const spans = [...edits].reverse().map((e) => {
      const at = e.offset + shift;
      shift += e.value.length - e.original.length;
      return [at, at + e.value.length] as const;
    });
    this.matches = this.matches.filter((m) => !spans.some(([a, b]) => m.offset <= b && m.offset + m.length >= a));
    this.version++;
    this.requestRender();
    this.schedule(DEBOUNCE_MS);
    if (edits.length) this.showUndo(edits, this.adapter.getText(), interrupted);
  }

  private showUndo(edits: Array<{ offset: number; original: string; value: string }>, textAfter: string, interrupted = false): void {
    const toast = el('div', 'relis-popover relis-toast');
    toast.setAttribute('role', 'status');
    keepFocus(toast);
    const n = edits.length;
    toast.append(
      el('span', 'relis-toast-icon', '✓'),
      el('span', 'relis-toast-text', `${n} correction${n > 1 ? 's' : ''} appliquée${n > 1 ? 's' : ''}${interrupted ? ' (arrêt : le champ a réagi autrement que prévu)' : ''}`),
    );
    const undo = el('button', 'relis-btn relis-btn-ghost', 'Annuler');
    undo.setAttribute('type', 'button');
    undo.addEventListener('click', (event) => {
      event.stopPropagation();
      this.closePopover();
      this.syncText();
      if (this.adapter.getText() !== textAfter) return; // le texte a changé depuis : on ne touche à rien
      // Positions dans le texte corrigé : on cumule les écarts des corrections situées avant.
      const ascending = [...edits].sort((a, b) => a.offset - b.offset);
      let shift = 0;
      const placed = ascending.map((e) => {
        const at = e.offset + shift;
        shift += e.value.length - e.original.length;
        return { ...e, at };
      });
      for (const e of placed.reverse()) {
        const before = this.text;
        if (before.slice(e.at, e.at + e.value.length) !== e.value) break; // le texte ne correspond plus : on n'abîme rien
        const expected = before.slice(0, e.at) + e.original + before.slice(e.at + e.value.length);
        this.adapter.replace(e.at, e.value.length, e.original);
        if (this.text === before) this.syncText();
        if (this.adapter.getText() !== expected) {
          this.syncText();
          break;
        }
      }
      this.version++;
      this.requestRender();
      this.schedule(0);
    });
    toast.append(undo);
    overlayRoot(this.kind).append(toast);
    const anchor = this.badge.getBoundingClientRect();
    positionNear(toast, new DOMRect(anchor.right - 280, anchor.top, 280, anchor.height), this.kind, 280, true);
    this.popover = toast;
    setTimeout(() => {
      if (this.popover === toast) this.closePopover();
    }, 6000);
  }

  private async addWord(match: Match): Promise<void> {
    const word = matchedText(this.text, match).trim();
    const current = await getSettings();
    if (word && !current.personalDictionary.some((w) => w.toLowerCase() === word.toLowerCase())) {
      await updateSettings({ personalDictionary: [...current.personalDictionary, word] });
    }
    this.matches = this.matches.filter((m) => m !== match);
    this.version++;
    this.closePopover();
    this.requestRender();
  }

  private async disableRule(match: Match): Promise<void> {
    const current = await getSettings();
    if (!current.disabledRules.includes(match.rule.id)) await updateSettings({ disabledRules: [...current.disabledRules, match.rule.id] });
    this.matches = this.matches.filter((m) => m.rule.id !== match.rule.id);
    this.version++;
    this.closePopover();
    this.requestRender();
  }

  /** Un conteneur défilant qui contient le champ a bougé : la bulle n'est plus en face de son mot. */
  onContainerScroll(target: EventTarget | null): void {
    // Le défilement de la page (cible = document) déplace aussi la bulle : on ne la ferme que pour
    // un conteneur intérieur qui fait défiler le champ sous elle.
    if (!this.popover) return;
    if (target instanceof Element && target !== this.element && target.contains(this.element)) this.closePopover();
  }

  recheck(): void {
    this.checkedText = null;
    if (deepActiveElement() === this.element || this.matches.length) this.schedule(0);
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.sequence++;
    void browser.runtime.sendMessage({ type: 'cancel', fieldKey: this.key } satisfies RequestMessage).catch(() => undefined);
    for (const [target, type, listener] of this.listeners) target.removeEventListener(type, listener);
    this.resizeObserver.disconnect();
    this.closePopover();
    this.layer.remove();
    this.badge.remove();
    this.adapter.dispose();
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Rendu groupé (une passe par image)                                                          */
/* ------------------------------------------------------------------------------------------ */
const dirty = new Set<FieldController>();
let frame = 0;

function scheduleRender(controller?: FieldController, force = false): void {
  if (force) {
    for (const c of controller ? [controller] : controllers.values()) c.requestRender(true);
    return;
  }
  if (controller) dirty.add(controller);
  else for (const c of controllers.values()) dirty.add(c);
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const batch = [...dirty];
    dirty.clear();
    // D'abord toutes les lectures (positions), puis les rendus : pas d'alternance lecture/écriture
    // qui forcerait un recalcul de mise en page par champ.
    const visible = batch.filter((c) => !c.isFarOffscreen());
    for (const c of visible) c.render();
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Découverte des champs (focus + MutationObserver, Shadow DOM compris)                        */
/* ------------------------------------------------------------------------------------------ */
/**
 * Les contrôleurs sont créés paresseusement, au premier focus : une page avec 300 champs ne paie
 * rien tant qu'on n'y écrit pas. Le MutationObserver sert à suivre les SPA : champ remplacé ou
 * retiré (Gmail, LinkedIn), champ inséré déjà actif (autofocus), attributs qui changent.
 */
function register(target: Element): FieldController | null {
  if (!active) return null;
  const host = editingHost(target);
  if (!host || !isEligible(host)) return null;
  let controller = controllers.get(host);
  if (!controller) {
    controller = new FieldController(host);
    controllers.set(host, controller);
    observeShadowRoot(host);
  }
  return controller;
}

const observedRoots = new WeakSet<Node>();
function observeShadowRoot(element: Element): void {
  const root = element.getRootNode();
  if (root instanceof ShadowRoot && !observedRoots.has(root)) {
    observedRoots.add(root);
    observer.observe(root, OBSERVER_OPTIONS);
  }
}

function cleanup(): void {
  for (const [element, controller] of controllers) {
    if (!element.isConnected || !isEligible(element)) {
      controller.dispose();
      controllers.delete(element);
    }
  }
}

let maintenanceScheduled = false;
function scheduleMaintenance(): void {
  if (maintenanceScheduled) return;
  maintenanceScheduled = true;
  const run = () => {
    maintenanceScheduled = false;
    cleanup();
    const focused = deepActiveElement();
    if (focused) register(focused)?.engage();
    scheduleRender();
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 500 });
  else setTimeout(run, 200);
}

const OBSERVER_OPTIONS: MutationObserverInit = {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['contenteditable', 'type', 'disabled', 'readonly', 'spellcheck', 'style', 'class', 'hidden'],
};

const observer = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
    if (target?.closest('[data-relis="root"]')) continue; // nos propres éléments
    scheduleMaintenance();
    return;
  }
});

function engageFromEvent(event: Event): void {
  // composedPath()[0] : l'élément réel, même dans un Shadow DOM (event.target est « reciblé »).
  const target = (event.composedPath()[0] ?? event.target) as EventTarget | null;
  if (target instanceof Element) register(target)?.engage();
}

/**
 * Point d'entrée principal : le focus. Gecko n'émet AUCUN événement focus quand la fenêtre n'est
 * pas active (champ sélectionné avant le chargement de l'extension, fenêtre en arrière-plan,
 * autofocus) : on démarre donc aussi sur un clic ou une saisie dans un champ.
 */
function onFocusIn(event: FocusEvent): void {
  engageFromEvent(event);
}

function onPointerDown(event: PointerEvent): void {
  engageFromEvent(event);
}

function onAnyInput(event: Event): void {
  const target = (event.composedPath()[0] ?? event.target) as EventTarget | null;
  if (target instanceof HTMLElement && !controllers.has(target) && !(target.isContentEditable && [...controllers.keys()].some((host) => host.contains(target)))) {
    const controller = register(target);
    controller?.engage();
  }
}

function onDocumentMouseDown(event: MouseEvent): void {
  const target = (event.composedPath()[0] ?? event.target) as Node;
  for (const controller of controllers.values()) {
    if (!controller.ownsPopover(target) && target !== controller.element && !controller.element.contains(target)) controller.closePopover();
  }
}

function onScroll(event: Event): void {
  for (const controller of controllers.values()) controller.onContainerScroll(event.target);
  scheduleRender();
}

/* Zoom navigateur (Ctrl +/−) : la densité de pixels change ; on se réabonne à chaque palier. */
let zoomQuery: MediaQueryList | null = null;
function watchZoom(): void {
  zoomQuery?.removeEventListener('change', onZoom);
  zoomQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  zoomQuery.addEventListener('change', onZoom);
}
function onZoom(): void {
  watchZoom();
  scheduleRender(undefined, true);
}

/* Déplacements sans scroll ni resize (contenu inséré au-dessus, fenêtre Gmail déplacée…). */
let poll: ReturnType<typeof setInterval> | undefined;
let lastFocusedRect = '';
function pollFocusedField(): void {
  if (document.hidden) return;
  const focused = deepActiveElement();
  const controller = focused ? controllers.get(focused as HTMLElement) : undefined;
  // Valeur changée par la page sans événement (champ vidé après envoi…) : le champ actif et
  // ceux qui affichent encore des alertes.
  let checked = 0;
  for (const c of controllers.values()) {
    if (c === controller || !c.hasAlerts) continue;
    c.pollValue();
    if (++checked >= 20) break;
  }
  controller?.pollValue();
  if (!controller) return;
  const r = controller.element.getBoundingClientRect();
  const signature = `${r.left},${r.top},${r.width},${r.height}`;
  if (signature !== lastFocusedRect) {
    lastFocusedRect = signature;
    controller.requestRender();
  }
}

function start(): void {
  if (active) return;
  active = true;
  observer.observe(document.documentElement, OBSERVER_OPTIONS);
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('input', onAnyInput, true);
  document.addEventListener('mousedown', onDocumentMouseDown, true);
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', onZoomOrResize, { passive: true });
  window.visualViewport?.addEventListener('resize', onZoomOrResize, { passive: true });
  window.visualViewport?.addEventListener('scroll', onZoomOrResize, { passive: true });
  watchZoom();
  document.fonts?.addEventListener('loadingdone', onFontsLoaded);
  poll = setInterval(pollFocusedField, POSITION_POLL_MS);
  const focused = deepActiveElement();
  if (focused) register(focused)?.engage();
}

function onZoomOrResize(): void {
  scheduleRender(undefined, true);
}

/* Polices web chargées après coup : les largeurs de texte changent. */
function onFontsLoaded(): void {
  scheduleRender(undefined, true);
}

function stop(): void {
  if (!active) return;
  active = false;
  observer.disconnect();
  document.removeEventListener('focusin', onFocusIn, true);
  document.removeEventListener('pointerdown', onPointerDown, true);
  document.removeEventListener('input', onAnyInput, true);
  document.removeEventListener('mousedown', onDocumentMouseDown, true);
  document.removeEventListener('scroll', onScroll, { capture: true });
  window.removeEventListener('resize', onZoomOrResize);
  window.visualViewport?.removeEventListener('resize', onZoomOrResize);
  window.visualViewport?.removeEventListener('scroll', onZoomOrResize);
  zoomQuery?.removeEventListener('change', onZoom);
  document.fonts?.removeEventListener('loadingdone', onFontsLoaded);
  clearInterval(poll);
  for (const controller of controllers.values()) controller.dispose();
  controllers.clear();
}

function apply(next: ExtensionSettings): void {
  const previous = settings;
  settings = next;
  const shouldRun = next.enabled && !isDomainDisabled(topHostname(), next);
  if (!shouldRun) return stop();
  if (!active) return start();
  // Langue, niveau, dictionnaire… modifiés : on revérifie les champs en cours.
  if (previous && JSON.stringify(previous) !== JSON.stringify(next)) for (const controller of controllers.values()) controller.recheck();
}

// Pas d'injection dans les pages de l'extension ni dans les documents non HTML (SVG, XML).
/** État visible par la page de test et le diagnostic : loaded → active | disabled | error. */
function mark(state: 'loaded' | 'active' | 'disabled' | 'error'): void {
  document.documentElement.setAttribute('data-relis-ext', state);
}

if (document.documentElement instanceof HTMLElement && location.protocol !== 'moz-extension:') {
  // Après une mise à jour ou un rechargement de l'extension, l'ancienne instance a pu laisser son
  // interface (pastilles, soulignements) dans la page : on la retire avant d'afficher la nôtre.
  for (const stale of document.querySelectorAll('[data-relis="root"]')) stale.remove();
  mark('loaded');
  getSettings()
    .then((loaded) => {
      apply(loaded);
      mark(active ? 'active' : 'disabled');
    })
    .catch((error: unknown) => {
      mark('error');
      console.error('[Relis] démarrage impossible :', error);
    });
  onSettingsChanged((next) => {
    apply(next);
    mark(active ? 'active' : 'disabled');
  });
}

