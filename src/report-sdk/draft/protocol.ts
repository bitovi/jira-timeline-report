/**
 * Messages between a local report file (the shell) and the app tab it opened.
 *
 * The tab asks once a second; the file answers when it has something newer. The tab does the asking because the file's
 * own timers are slowed to one a minute while it is in the background, and messages aren't.
 *
 * The app takes drafts only from `window.opener`, whatever its origin: a local file has none ("null"). So any page can
 * send a draft, and the app treats its code like a published report's: it runs in the report frame, and publishing
 * takes a click. The file sends its code only to the app's origin. Issues never go to the file.
 */
import type { DraftText } from './file';

/** App → file. `have` is the last version received. */
export interface DraftPoll {
  type: 'report-draft:poll';
  have: string | null;
}

/** File → app. */
export interface DraftUpdate {
  type: 'report-draft:update';
  version: string;
  file: DraftText;
}

/** The hidden copy of the file that the shell loads to see whether it changed → the shell. */
export interface DraftProbe {
  type: 'report-draft:probe';
  file: DraftText;
}

export const POLL_MS = 1000;
/** The app's address for a draft, under its own origin. */
export const DRAFT_SEARCH = '?draft=1&primaryReportType=custom';
export const isDraftSearch = (search: string) => new URLSearchParams(search).get('draft') === '1';
