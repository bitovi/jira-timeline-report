// Polyfills first: react-dom and the kit need `document` and `customElements` when they load.
import '@remote-dom/core/polyfill';
import '@remote-dom/react/polyfill';
import { createRoot } from 'react-dom/client';
import { Thread, type ThreadMessageTarget } from '@quilted/threads';
import type { RemoteConnection } from '@remote-dom/core';
import type { RemoteRootElement } from '@remote-dom/core/elements';
import { installStyleShim } from './style-shim';
import { defineKitElements } from './kit';
import { Report } from './Report';

installStyleShim(globalThis.Element);
defineKitElements();

export interface WorkerApi {
  render(connection: RemoteConnection): Promise<void>;
}

const api: WorkerApi = {
  async render(connection) {
    const root = document.createElement('remote-root') as InstanceType<typeof RemoteRootElement>;
    root.connect(connection);
    document.body.append(root);
    createRoot(root).render(<Report />);
  },
};

type Endpoint = Pick<MessagePort, 'postMessage' | 'addEventListener'> & { start?: () => void };

function targetFor(endpoint: Endpoint): ThreadMessageTarget {
  endpoint.start?.();
  return {
    send: (message, transferables) => endpoint.postMessage(message, transferables ?? []),
    listen: (listener, { signal }) =>
      endpoint.addEventListener('message', (event) => listener((event as MessageEvent).data), { signal }),
  };
}

// The frame page sends exactly one `connect`: with the host's port (transport B), or without one, in which case it
// relays this worker's own messages (transport A). Later `connect` messages are ignored.
let connected = false;
self.addEventListener('message', (event: MessageEvent) => {
  if (connected || event.data?.type !== 'connect') return;
  connected = true;
  const port: MessagePort | undefined = event.data.port;
  new Thread<Record<string, never>, WorkerApi>(targetFor(port ?? (self as unknown as Endpoint)), { exports: api });
});
