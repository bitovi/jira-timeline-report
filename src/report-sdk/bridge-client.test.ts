import { describe, expect, it } from 'vitest';

import { BridgeError, createBridgeClient, type BridgeTransport } from './bridge-client';

function fakeTransport() {
  const sent: Array<Record<string, unknown>> = [];
  let listener: (data: unknown) => void = () => {};
  const transport: BridgeTransport = {
    send: (message) => sent.push(message),
    subscribe(next) {
      listener = next;
      return () => {};
    },
  };
  return { transport, sent, reply: (data: unknown) => listener(data) };
}

describe('createBridgeClient', () => {
  it('sends the request with a fresh id and resolves with the matching reply', async () => {
    const { transport, sent, reply } = fakeTransport();
    const client = createBridgeClient(transport);

    const first = client.request({ type: 'getData', name: 'work' });
    const second = client.request({ type: 'getContext' });
    expect(sent).toEqual([
      { type: 'getData', name: 'work', id: 'sdk-1' },
      { type: 'getContext', id: 'sdk-2' },
    ]);

    // Out of order on purpose: replies are matched by id, not arrival.
    reply({ id: 'sdk-2', ok: true, data: { roundTo: 'day' } });
    reply({ id: 'sdk-1', ok: true, data: { issues: [] } });
    await expect(second).resolves.toEqual({ roundTo: 'day' });
    await expect(first).resolves.toEqual({ issues: [] });
  });

  it('rejects with a BridgeError carrying the host status', async () => {
    const { transport, reply } = fakeTransport();
    const client = createBridgeClient(transport);

    const pending = client.request({ type: 'getIssues', jql: 'project = X' });
    reply({ id: 'sdk-1', ok: false, error: { message: 'JQL must be bounded', status: 400 } });

    const error = await pending.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BridgeError);
    expect(error).toMatchObject({ message: 'JQL must be bounded', status: 400 });
  });

  it('ignores messages that are not replies to an outstanding request', async () => {
    const { transport, reply } = fakeTransport();
    const client = createBridgeClient(transport);
    const pending = client.request({ type: 'getContext' });

    for (const noise of [null, 'sdk-1', { id: 7 }, { id: 'sdk-99', ok: true, data: 'wrong' }]) reply(noise);
    reply({ id: 'sdk-1', ok: true, data: 'right' });
    // A second reply to an answered id is dropped, not re-delivered.
    reply({ id: 'sdk-1', ok: true, data: 'late' });

    await expect(pending).resolves.toBe('right');
  });
});
