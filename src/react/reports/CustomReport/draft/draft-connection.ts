/**
 * The app tab's end of a local report file (src/report-sdk/draft/protocol.ts): asks the page that opened this tab for the
 * report once a second and keeps the last one that parsed.
 *
 * Module state, because two separate parts of the shell read it: the draft bar, and the report itself, which only
 * renders once the issues have loaded. The bar must keep working before that: a bad JQL is fixed in the file.
 */
import { useSyncExternalStore } from 'react';

import { parseDraft, type Draft } from '../../../../report-sdk/draft/file';
import { POLL_MS, type DraftPoll, type DraftUpdate } from '../../../../report-sdk/draft/protocol';

export interface DraftState {
  /** `lost`: opened without a report file, or the file was closed. */
  status: 'waiting' | 'connected' | 'lost';
  draft?: Draft;
  /** What is wrong with the file's latest version; `draft` is still the one before. */
  error?: string;
  receivedAt?: Date;
}

export function createDraftConnection(self: Window = window) {
  let state: DraftState = { status: 'waiting' };
  let version: string | null = null;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<DraftState>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };

  const onMessage = (event: MessageEvent) => {
    // Only the page that opened this tab. Its origin says nothing: a local file has none.
    if (!self.opener || event.source !== self.opener) return;
    const data = event.data as DraftUpdate | undefined;
    if (data?.type !== 'report-draft:update' || typeof data.version !== 'string') return;
    version = data.version;
    try {
      set({ status: 'connected', draft: parseDraft(data.file), error: undefined, receivedAt: new Date() });
    } catch (error) {
      set({ status: 'connected', error: (error as Error).message });
    }
  };

  const poll = () => {
    if (!self.opener || self.opener.closed) {
      if (state.status !== 'lost') set({ status: 'lost' });
      return;
    }
    // Any origin: it only says "send me the report".
    self.opener.postMessage({ type: 'report-draft:poll', have: version } satisfies DraftPoll, '*');
  };

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      self.addEventListener('message', onMessage);
      poll();
      const timer = setInterval(poll, POLL_MS);
      return () => {
        clearInterval(timer);
        self.removeEventListener('message', onMessage);
      };
    },
  };
}

export const draftConnection = createDraftConnection();

export const useDraft = (): DraftState => useSyncExternalStore(draftConnection.subscribe, draftConnection.getState);
