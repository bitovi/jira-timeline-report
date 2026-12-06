import type { BridgeReply, BridgeRequest } from './types';

/**
 * How the client talks to the host. In the sandbox frame: `send` posts to `parent`, `subscribe`
 * listens for messages whose source is `parent` (see `host-entry.ts`). Injected so tests need no
 * frames.
 */
export interface BridgeTransport {
  send(message: BridgeRequest & { id: string }): void;
  /** Calls `listener` with each message from the host; returns an unsubscribe. */
  subscribe(listener: (data: unknown) => void): () => void;
}

export class BridgeError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'BridgeError';
  }
}

const isReply = (data: unknown): data is BridgeReply =>
  typeof data === 'object' && data !== null && typeof (data as { id?: unknown }).id === 'string';

/** Report side of the bridge: sends a request and resolves with the host's matching reply. */
export function createBridgeClient(transport: BridgeTransport) {
  const pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  let next = 0;

  transport.subscribe((data) => {
    if (!isReply(data)) return;
    const waiting = pending.get(data.id);
    if (!waiting) return;
    pending.delete(data.id);
    if (data.ok) waiting.resolve(data.data);
    else waiting.reject(new BridgeError(data.error?.message ?? 'Bridge request failed', data.error?.status));
  });

  return {
    request<T>(request: BridgeRequest): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const id = `sdk-${++next}`;
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
        transport.send({ ...request, id });
      });
    },
  };
}

export type BridgeClient = ReturnType<typeof createBridgeClient>;
