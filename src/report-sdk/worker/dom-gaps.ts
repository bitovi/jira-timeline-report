/**
 * Small gaps in Remote DOM's fake `window` that common libraries trip over; not tied to any framework. React, for
 * one, checks `element instanceof window.HTMLIFrameElement` on every commit, and reads `window.location` and
 * `window.navigator`. Same fixes as `@remote-dom/react/polyfill`, which the SDK can't import (it is React's).
 */
export function fillDomGaps(): void {
  const win = (globalThis as unknown as { window: Record<string, unknown> }).window;
  const define = (name: string, value: unknown) => {
    for (const target of [win, globalThis as unknown as Record<string, unknown>]) {
      if (target[name] === undefined)
        Object.defineProperty(target, name, { value, configurable: true, writable: true });
    }
  };
  define('HTMLIFrameElement', class HTMLIFrameElement extends HTMLElement {});
  define('location', globalThis.location ?? { protocol: 'https:' });
  define('navigator', globalThis.navigator ?? { userAgent: '' });
}
