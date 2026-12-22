import { REPORT_CONTEXT_VERSION, type WorkerReportContext } from '../types';
import { MAX_FRAME_HEIGHT, mountWorkerFrame, type WorkerFrameOptions } from './worker-frame';

const FRAME_URL = '/report-frame.html';
const CONTEXT: WorkerReportContext = {
  version: REPORT_CONTEXT_VERSION,
  rollupLevels: [],
  baseUrl: 'https://example.atlassian.net',
  compareTo: '2026-12-01T00:00:00.000Z',
  roundTo: 'day',
};

const DATA = { rolledUp: [] };

const mount = (options: Partial<WorkerFrameOptions> = {}) => {
  const container = document.createElement('div');
  document.body.append(container);
  const onError = vi.fn();
  const onWarn = vi.fn();
  const frame = mountWorkerFrame(container, { code: 'report()', frameUrl: FRAME_URL, onError, onWarn, ...options });
  const frameWindow = frame.iframe.contentWindow!;
  const postMessage = vi.spyOn(frameWindow, 'postMessage');
  const fromFrame = (data: unknown, source: Window | null = frameWindow) =>
    window.dispatchEvent(new MessageEvent('message', { data, source }));
  return { container, frame, postMessage, fromFrame, onError, onWarn };
};

describe('mountWorkerFrame', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('frames the static frame page with scripts only: an opaque origin', () => {
    const { container, frame } = mount();

    expect(container.contains(frame.iframe)).toBe(true);
    expect(frame.iframe.getAttribute('src')).toBe(FRAME_URL);
    expect(frame.iframe.getAttribute('sandbox')).toBe('allow-scripts');
    expect(frame.iframe.getAttribute('referrerpolicy')).toBe('no-referrer');
  });

  it('sends the code once the frame is ready, then the latest issues', () => {
    const { frame, postMessage, fromFrame } = mount();

    frame.sendIssues([{ key: 'A-1' }], CONTEXT, DATA);
    frame.sendIssues([{ key: 'A-2' }], CONTEXT, DATA);
    expect(postMessage).not.toHaveBeenCalled();

    fromFrame({ type: 'ready' });
    frame.sendIssues([{ key: 'A-3' }], CONTEXT, DATA);

    expect(postMessage.mock.calls.map(([message]) => message)).toEqual([
      { type: 'mount', code: 'report()' },
      { type: 'issues', issues: [{ key: 'A-2' }], context: CONTEXT, data: DATA },
      { type: 'issues', issues: [{ key: 'A-3' }], context: CONTEXT, data: DATA },
    ]);
  });

  it('ignores messages from any other window, and a second ready', () => {
    const { postMessage, fromFrame, onError } = mount();

    fromFrame({ type: 'ready' }, window);
    fromFrame({ type: 'error', message: 'x' }, null);
    expect(postMessage).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();

    fromFrame({ type: 'ready' });
    fromFrame({ type: 'ready' });
    expect(postMessage).toHaveBeenCalledTimes(1);
  });

  it('sizes the iframe to the content height the frame reports, within limits', () => {
    const { frame, fromFrame } = mount();

    fromFrame({ type: 'size', height: 321.4 });
    expect(frame.iframe.style.height).toBe('322px');

    fromFrame({ type: 'size', height: 1e9 });
    expect(frame.iframe.style.height).toBe(`${MAX_FRAME_HEIGHT}px`);

    fromFrame({ type: 'size', height: 'tall' });
    fromFrame({ type: 'size', height: -5 });
    expect(frame.iframe.style.height).toBe('0px');
  });

  it('reports errors and warnings from the frame', () => {
    const { fromFrame, onError, onWarn } = mount();

    fromFrame({ type: 'error', message: 'boom' });
    fromFrame({ type: 'warn', message: 'dropped element <script>' });

    expect(onError).toHaveBeenCalledWith(new Error("The report's own error message: “boom”"));
    expect(onWarn).toHaveBeenCalledWith('dropped element <script>');
  });

  it('stops sending if the frame document is replaced', () => {
    const { frame, postMessage, fromFrame, onError } = mount();
    fromFrame({ type: 'ready' });
    postMessage.mockClear();

    frame.iframe.dispatchEvent(new Event('load'));
    frame.iframe.dispatchEvent(new Event('load'));
    frame.sendIssues([], CONTEXT, DATA);

    expect(postMessage).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/replaced/) }));
  });

  it('gives up when the frame never says it is ready', () => {
    vi.useFakeTimers();
    const { container, onError } = mount({ timeoutMs: 1000 });

    vi.advanceTimersByTime(1000);

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/didn't load/) }));
    expect(container.querySelector('iframe')).toBeNull();
  });

  it('removes the frame and stops listening on destroy', () => {
    const { container, frame, postMessage, fromFrame } = mount();

    frame.destroy();
    fromFrame({ type: 'ready' });

    expect(container.contains(frame.iframe)).toBe(false);
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('opens a work-item link the user clicked, after checking it against the context’s site', () => {
    const onOpen = vi.fn();
    const { frame, fromFrame, onWarn } = mount({ onOpen });
    frame.sendIssues([], CONTEXT, DATA);
    fromFrame({ type: 'ready' });

    fromFrame({ type: 'open', url: 'https://example.atlassian.net/browse/IMP-7' });
    fromFrame({ type: 'open', url: 'https://evil.example/browse/IMP-7' });
    fromFrame({ type: 'open', url: 'https://example.atlassian.net/browse/IMP-7?leak=1' });

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith('https://example.atlassian.net/browse/IMP-7');
    expect(onWarn).toHaveBeenCalledWith(expect.stringMatching(/refused to open/));
  });

  it('opens nothing before it knows the site, or for another window', () => {
    const onOpen = vi.fn();
    const { frame, fromFrame } = mount({ onOpen });
    fromFrame({ type: 'ready' });
    fromFrame({ type: 'open', url: 'https://example.atlassian.net/browse/IMP-7' });
    frame.sendIssues([], CONTEXT, DATA);
    fromFrame({ type: 'open', url: 'https://example.atlassian.net/browse/IMP-7' }, window);

    expect(onOpen).not.toHaveBeenCalled();
  });

  it("labels and caps a report's error text, so it can't pose as the app", () => {
    const { fromFrame, onError } = mount();
    fromFrame({ type: 'ready' });
    fromFrame({
      type: 'error',
      message: `Session expired.\n\nSign in again at https://evil.example ${'x'.repeat(500)}`,
    });

    const shown = (onError.mock.calls.at(-1)![0] as Error).message;
    expect(shown).toMatch(/^The report's own error message: “Session expired\. Sign in again/);
    expect(shown.length).toBeLessThan(260);
  });
});
