import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { applyMany, issueGroup, type Match } from '@relis/engine/client';
import { MatchCard } from './MatchCard.tsx';

export interface EditorHandle {
  /** Remplace une portée du texte en conservant l'historique d'annulation (Ctrl+Z). */
  replaceRange(offset: number, length: number, value: string): void;
  /** Applique plusieurs corrections en une seule étape d'annulation. */
  replaceMany(edits: Array<{ offset: number; length: number; value: string }>): void;
  /** Sélectionne et fait défiler jusqu'à une alerte. */
  reveal(match: Match): void;
  focus(): void;
}

export const matchId = (m: Match) => `${m.offset}:${m.length}:${m.rule.id}:${m.rule.subId ?? ''}`;

interface Props {
  text: string;
  onChange: (text: string) => void;
  matches: Match[];
  activeId: string | null;
  onActivate: (id: string | null) => void;
  onApply: (match: Match, value: string) => void;
  onIgnore: (match: Match) => void;
  onAddWord: (match: Match) => void;
  onDisableRule: (match: Match) => void;
  placeholder?: string;
  /** Sélection (ou curseur) dans le texte, pour la reformulation. */
  onSelectionChange?: (start: number, end: number) => void;
}

/** Remplacement « natif » : passe par execCommand pour garder Ctrl+Z, sinon met à jour l'état. */
function nativeReplace(textarea: HTMLTextAreaElement, start: number, end: number, value: string, fallback: (next: string) => void) {
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(start, end);
  let done = false;
  try {
    done = document.execCommand('insertText', false, value);
  } catch {
    done = false;
  }
  if (!done || textarea.value.slice(start, start + value.length) !== value) {
    const next = textarea.value.slice(0, start) + value + textarea.value.slice(end);
    fallback(next);
    requestAnimationFrame(() => textarea.setSelectionRange(start + value.length, start + value.length));
  }
}

export const Editor = forwardRef<EditorHandle, Props>(function Editor(
  { text, onChange, matches, activeId, onActivate, onApply, onIgnore, onAddWord, onDisableRule, placeholder, onSelectionChange },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popover, setPopover] = useState<{ id: string; top: number; left: number } | null>(null);

  // Alertes sans chevauchement pour le surlignage (les autres restent listées dans le panneau).
  const highlighted = useMemo(() => {
    const sorted = [...matches].sort((a, b) => a.offset - b.offset || b.length - a.length);
    const result: Match[] = [];
    let cursor = 0;
    for (const m of sorted) {
      if (m.offset < cursor || m.offset + m.length > text.length) continue;
      result.push(m);
      cursor = m.offset + m.length;
    }
    return result;
  }, [matches, text.length]);

  const segments = useMemo(() => {
    const nodes: ReactNode[] = [];
    let cursor = 0;
    for (const m of highlighted) {
      if (m.offset > cursor) nodes.push(text.slice(cursor, m.offset));
      const id = matchId(m);
      nodes.push(
        <mark key={id} data-mid={id} className={`hl hl-${issueGroup(m)} ${id === activeId ? 'hl-active' : ''}`}>
          {text.slice(m.offset, m.offset + m.length)}
        </mark>,
      );
      cursor = m.offset + m.length;
    }
    nodes.push(text.slice(cursor));
    // Une ligne vide finale doit avoir une hauteur, comme dans le textarea.
    nodes.push('​');
    return nodes;
  }, [highlighted, text, activeId]);

  const positionPopover = useCallback((id: string) => {
    const container = containerRef.current;
    const mark = backdropRef.current?.querySelector<HTMLElement>(`mark[data-mid="${CSS.escape(id)}"]`);
    if (!container || !mark) return setPopover(null);
    const box = container.getBoundingClientRect();
    const rects = mark.getClientRects();
    const rect = rects[rects.length - 1] ?? mark.getBoundingClientRect();
    const width = Math.min(360, box.width - 16);
    const left = Math.max(8, Math.min(rect.left - box.left - 12, box.width - width - 8));
    setPopover({ id, top: rect.bottom - box.top + 8, left });
  }, []);

  const openAtCaret = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea || textarea.selectionStart !== textarea.selectionEnd) return;
    const caret = textarea.selectionStart;
    const hit = highlighted
      .filter((m) => caret >= m.offset && caret <= m.offset + m.length)
      .sort((a, b) => a.length - b.length)[0];
    if (hit) {
      const id = matchId(hit);
      onActivate(id);
      positionPopover(id);
    } else {
      setPopover(null);
    }
  }, [highlighted, onActivate, positionPopover]);

  // Le texte change : on ferme la bulle si son alerte a disparu, sinon on la repositionne.
  useLayoutEffect(() => {
    if (!popover) return;
    if (!highlighted.some((m) => matchId(m) === popover.id)) setPopover(null);
    else positionPopover(popover.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlighted]);

  useEffect(() => {
    if (!popover) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || textareaRef.current?.contains(target)) return;
      setPopover(null);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setPopover(null);
    const onResize = () => positionPopover(popover.id);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [popover, positionPopover]);

  // Sélection suivie par événements natifs : le onSelect de React dépend du focus, que Firefox
  // n'envoie pas toujours (fenêtre inactive) ; ces événements-là arrivent dans tous les cas.
  const selectionRef = useRef(onSelectionChange);
  selectionRef.current = onSelectionChange;
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const report = () => selectionRef.current?.(textarea.selectionStart, textarea.selectionEnd);
    const onDocumentSelection = () => document.activeElement === textarea && report();
    const events = ['select', 'mouseup', 'keyup', 'input', 'focus'] as const;
    for (const type of events) textarea.addEventListener(type, report);
    document.addEventListener('selectionchange', onDocumentSelection);
    return () => {
      for (const type of events) textarea.removeEventListener(type, report);
      document.removeEventListener('selectionchange', onDocumentSelection);
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      replaceRange(offset, length, value) {
        const textarea = textareaRef.current;
        if (!textarea) return;
        nativeReplace(textarea, offset, offset + length, value, onChange);
        setPopover(null);
      },
      replaceMany(edits) {
        const textarea = textareaRef.current;
        if (!textarea || edits.length === 0) return;
        const next = applyMany(textarea.value, edits);
        nativeReplace(textarea, 0, textarea.value.length, next, onChange);
        setPopover(null);
      },
      reveal(match) {
        const textarea = textareaRef.current;
        const id = matchId(match);
        const mark = backdropRef.current?.querySelector<HTMLElement>(`mark[data-mid="${CSS.escape(id)}"]`);
        mark?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (textarea) {
          textarea.focus({ preventScroll: true });
          textarea.setSelectionRange(match.offset, match.offset + match.length);
        }
        setPopover(null);
      },
      focus() {
        textareaRef.current?.focus();
      },
    }),
    [onChange],
  );

  const popoverMatch = popover ? highlighted.find((m) => matchId(m) === popover.id) : undefined;

  return (
    <div ref={containerRef} className="relative min-h-[max(420px,calc(100vh-300px))] flex-1">
      <div ref={backdropRef} className="editor-shared editor-backdrop min-h-[max(420px,calc(100vh-300px))]" aria-hidden="true">
        {segments}
      </div>
      <textarea
        ref={textareaRef}
        className="editor-shared editor-input"
        value={text}
        onChange={(e) => onChange(e.target.value)}
        onMouseUp={() => setTimeout(openAtCaret, 0)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setPopover(null);
        }}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        aria-label="Texte à corriger"
        placeholder={placeholder}
      />
      {popover && popoverMatch && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Suggestion de correction"
          className="absolute z-20 w-[360px] max-w-[calc(100%-16px)] animate-fade-in rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-pop)]"
          style={{ top: popover.top, left: popover.left }}
        >
          <MatchCard
            match={popoverMatch}
            text={text}
            compact
            onApply={(value) => onApply(popoverMatch, value)}
            onIgnore={() => {
              onIgnore(popoverMatch);
              setPopover(null);
            }}
            onAddWord={() => {
              onAddWord(popoverMatch);
              setPopover(null);
            }}
            onDisableRule={() => {
              onDisableRule(popoverMatch);
              setPopover(null);
            }}
          />
        </div>
      )}
    </div>
  );
});
