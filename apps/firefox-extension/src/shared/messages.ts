import type { CheckResponse } from '@relis/engine/client';

export type Via = 'api' | 'local';

export type RequestMessage =
  | { type: 'check'; requestId: string; fieldKey: string; text: string; contentEditable: boolean }
  | { type: 'cancel'; fieldKey: string }
  | { type: 'status' }
  | { type: 'testApi'; apiUrl: string }
  | { type: 'openEditor'; text?: string };

export type CheckReply = { ok: true; response: CheckResponse; via: Via; fallback: boolean } | { ok: false; error: string; aborted?: boolean };

export interface StatusReply {
  apiUrl: string;
  api: 'ok' | 'down' | 'unknown';
  lastError: string | null;
  lastVia: Via | null;
}

export type TestReply = { ok: true; languages: number } | { ok: false; error: string };
