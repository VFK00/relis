import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { diffRange, shiftMatches, type CheckResponse, type Match } from '@relis/engine/client';
import { CheckerService, type Via } from './checker.ts';
import type { Settings } from './settings.ts';

export type EngineStatus =
  | { kind: 'idle' }
  | { kind: 'checking'; via: Via | null }
  | { kind: 'ready'; via: Via; fallback: boolean; durationMs: number }
  | { kind: 'error'; message: string };

export interface CheckerState {
  matches: Match[];
  status: EngineStatus;
  language: CheckResponse['language'] | null;
  loadingDictionary: string | null;
  incomplete: boolean;
}

const DEBOUNCE_MS = 350;

/**
 * Vérification en temps réel : anti-rebond de 350 ms après la frappe, annulation des requêtes
 * obsolètes (AbortController), recalage immédiat des soulignements pendant la saisie.
 */
export function useChecker(text: string, settings: Settings, service: CheckerService) {
  const [state, setState] = useState<CheckerState>({ matches: [], status: { kind: 'idle' }, language: null, loadingDictionary: null, incomplete: false });
  const textRef = useRef(text);
  const previousText = useRef(text);
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastVia = useRef<Via | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const run = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    controller.current?.abort();
    const current = textRef.current;
    if (!current.trim()) {
      setState((s) => ({ ...s, matches: [], status: { kind: 'idle' }, incomplete: false }));
      return;
    }
    const ctrl = new AbortController();
    controller.current = ctrl;
    setState((s) => ({ ...s, status: { kind: 'checking', via: lastVia.current } }));
    try {
      const result = await service.check({ text: current, settings: settingsRef.current }, ctrl.signal);
      if (ctrl.signal.aborted || textRef.current !== current) return; // réponse obsolète
      lastVia.current = result.via;
      setState((s) => ({
        ...s,
        matches: result.response.matches,
        language: result.response.language,
        incomplete: result.response.warnings.incompleteResults,
        status: { kind: 'ready', via: result.via, fallback: result.fallback, durationMs: result.durationMs },
      }));
    } catch (error) {
      if (ctrl.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return;
      setState((s) => ({ ...s, status: { kind: 'error', message: error instanceof Error ? error.message : String(error) } }));
    }
  }, [service]);

  // Saisie : recalage instantané + vérification différée.
  useEffect(() => {
    textRef.current = text;
    if (previousText.current !== text) {
      const change = diffRange(previousText.current, text);
      previousText.current = text;
      setState((s) => ({ ...s, matches: shiftMatches(s.matches, change.offset, change.removed, change.inserted) }));
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void run(), DEBOUNCE_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [text, run]);

  // Changement de réglages (langue, niveau, moteur…) : vérification immédiate.
  const settingsKey = useMemo(
    () => JSON.stringify([settings.language, settings.level, settings.mode, settings.apiUrl, settings.apiKey, settings.username, settings.disabledRules, settings.personalDictionary]),
    [settings],
  );
  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsKey]);

  useEffect(() => service.local.onStatus((loading) => setState((s) => ({ ...s, loadingDictionary: loading }))), [service]);
  useEffect(() => () => controller.current?.abort(), []);

  return { ...state, recheck: run };
}
