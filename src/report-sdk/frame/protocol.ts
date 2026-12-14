/**
 * Messages between the app, the report frame (`report-frame.html`) and the worker (spec/045 § 0).
 *
 * App ⇄ frame: plain `postMessage`, accepted only from `parent` (in the frame) or the frame's window (in the app).
 * Frame ⇄ worker: `@quilted/threads` on the one `MessageChannel` the frame creates; the app never sees that traffic.
 *
 * Documented in docs/custom-reports-worker.md § The channel; update it with any change here.
 */
import type { RemoteConnection } from '@remote-dom/core';
import type { WorkerReportContext } from '../types';

export type AppToFrame =
  | { type: 'mount'; code: string }
  | { type: 'issues'; issues: unknown[]; context: WorkerReportContext };

export type FrameToApp =
  | { type: 'ready' }
  | { type: 'size'; height: number }
  | { type: 'error'; message: string }
  | { type: 'warn'; message: string };

/** The events the frame forwards from plain elements, when the report listens for them. */
export const FORWARDED_EVENTS = [
  'click',
  'dblclick',
  'input',
  'change',
  'submit',
  'keydown',
  'keyup',
  'focusin',
  'focusout',
  'pointerenter',
  'pointerleave',
] as const;

export type ForwardedEventType = (typeof FORWARDED_EVENTS)[number];

/** A plain summary of a real event in the frame. Never the event object, never a node from the frame. */
export interface ForwardedEvent {
  /** The Remote DOM id of the target element. */
  id: string;
  type: ForwardedEventType;
  bubbles: boolean;
  key?: string;
  code?: string;
  value?: string;
  checked?: boolean;
  selectedIndex?: number;
  button?: number;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

/** What the worker exports to the frame. */
export interface WorkerApi {
  render(connection: RemoteConnection): Promise<void>;
  setIssues(issues: unknown[], context: WorkerReportContext): Promise<void>;
  dispatch(event: ForwardedEvent): Promise<void>;
}

/** What the frame exports to the worker. */
export interface FrameApi {
  /** The forwarded event types the report has listeners for; the frame listens only for these. */
  listen(types: string[]): Promise<void>;
}
