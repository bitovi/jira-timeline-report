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

export interface NetworkProbe {
  fetch: string;
  webSocket: string;
  rtcPeerConnection: string;
}

export interface WorkerApi {
  render(connection: RemoteConnection): Promise<void>;
  /** Stands in for hostile report code: tries every network path a worker has. */
  probeNetwork(urls: { httpUrl: string; wsUrl: string }): Promise<NetworkProbe>;
}

const api: WorkerApi = {
  async render(connection) {
    const root = document.createElement('remote-root') as InstanceType<typeof RemoteRootElement>;
    root.connect(connection);
    document.body.append(root);
    createRoot(root).render(<Report />);
  },
  async probeNetwork({ httpUrl, wsUrl }) {
    const fetchResult = await fetch(httpUrl).then(
      () => 'sent',
      (error: Error) => `blocked (${error.name})`,
    );
    const webSocket = await new Promise<string>((resolve) => {
      try {
        const socket = new WebSocket(wsUrl);
        socket.onopen = () => resolve('open');
        socket.onerror = () => resolve('error');
        setTimeout(() => resolve('no answer'), 1500);
      } catch (error) {
        resolve(`threw (${(error as Error).name})`);
      }
    });
    return {
      fetch: fetchResult,
      webSocket,
      rtcPeerConnection: typeof (globalThis as { RTCPeerConnection?: unknown }).RTCPeerConnection,
    };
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
