import { createDraftConnection } from './draft-connection';

const id = '0b8f3b0e-5a55-4a0c-9a53-6f3f6f0c8d11';
const file = (code: string) => ({ config: JSON.stringify({ id, name: 'Late', jql: 'type = Epic' }), code });

describe('createDraftConnection', () => {
  const setup = () => {
    const opener = { postMessage: vi.fn(), closed: false };
    const self = Object.assign(new EventTarget(), { opener }) as unknown as Window;
    const connection = createDraftConnection(self);
    const stop = connection.start();
    const send = (data: unknown, source: unknown = opener) =>
      self.dispatchEvent(Object.assign(new Event('message'), { data, source }));
    return { opener, connection, stop, send };
  };

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('asks its opener for the report, then only for newer versions', () => {
    const { opener, connection, stop, send } = setup();
    expect(opener.postMessage).toHaveBeenLastCalledWith({ type: 'report-draft:poll', have: null }, '*');

    send({ type: 'report-draft:update', version: 'a:1', file: file('one()') });
    expect(connection.getState()).toMatchObject({ status: 'connected', draft: { code: 'one()' } });

    vi.advanceTimersByTime(1000);
    expect(opener.postMessage).toHaveBeenLastCalledWith({ type: 'report-draft:poll', have: 'a:1' }, '*');
    stop();
  });

  it('ignores every other window', () => {
    const { connection, stop, send } = setup();
    send({ type: 'report-draft:update', version: 'x', file: file('evil()') }, { other: true });

    expect(connection.getState()).toEqual({ status: 'waiting' });
    stop();
  });

  it('keeps the last good version when the file has a mistake, and says when the file is closed', () => {
    const { opener, connection, stop, send } = setup();
    send({ type: 'report-draft:update', version: 'a:1', file: file('one()') });
    send({ type: 'report-draft:update', version: 'a:2', file: { config: '{', code: 'two()' } });
    expect(connection.getState()).toMatchObject({ draft: { code: 'one()' }, error: expect.stringContaining('JSON') });

    opener.closed = true;
    vi.advanceTimersByTime(1000);
    expect(connection.getState().status).toBe('lost');
    stop();
  });
});
