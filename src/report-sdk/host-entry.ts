/**
 * Entry for the host-injected runtime bundle (`npm run build:report-sdk`). The host prepends the
 * built IIFE to a report's document, inside the sandbox frame, when the manifest says
 * `sdk.provide: "host"`.
 *
 * Replies are accepted only from `parent` (the host). `'*'` as the target origin is required: the
 * frame's own origin is opaque and the host's isn't knowable from inside; the host identifies us by
 * `event.source`, never by origin.
 */
import { createBridgeClient } from './bridge-client';
import { createReportRuntime } from './runtime';

const bridge = createBridgeClient({
  send: (message) => parent.postMessage(message, '*'),
  subscribe(listener) {
    const onMessage = (event: MessageEvent) => {
      if (event.source === parent) listener(event.data);
    };
    addEventListener('message', onMessage);
    return () => removeEventListener('message', onMessage);
  },
});

(globalThis as { ReportSDK?: unknown }).ReportSDK = createReportRuntime(bridge);
