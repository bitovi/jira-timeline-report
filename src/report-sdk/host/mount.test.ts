import { chromiumVersion, mountReport, type MountReportOptions } from './mount';

const FRAME_URL = 'https://auth.example/report-frame';

const mount = (options: Partial<MountReportOptions> = {}) => {
  const container = document.createElement('div');
  document.body.append(container);
  const onError = vi.fn();
  let resolveControl!: (candidates: number) => void;
  const countLocalCandidates = vi.fn(() => new Promise<number>((resolve) => (resolveControl = resolve)));
  const report = mountReport(container, '<p>report</p>', {
    frameUrl: FRAME_URL,
    onError,
    countLocalCandidates,
    chromiumVersion: 158,
    ...options,
  });
  const frameWindow = report.iframe.contentWindow!;
  const postMessage = vi.spyOn(frameWindow, 'postMessage');
  const fromFrame = (data: unknown, source: Window | null = frameWindow) =>
    window.dispatchEvent(new MessageEvent('message', { data, source }));
  const isolated = async () => {
    fromFrame({ type: 'probe', candidates: 0 });
    resolveControl(1);
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalled());
  };
  const posted = (type: string) => postMessage.mock.calls.filter(([message]) => message.type === type);

  return {
    container,
    report,
    postMessage,
    fromFrame,
    isolated,
    posted,
    onError,
    resolveControl: (n: number) => resolveControl(n),
  };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('mountReport', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('loads the report frame page in an opaque-origin frame with scripts only', () => {
    const { container, report } = mount();

    expect(container.contains(report.iframe)).toBe(true);
    expect(report.iframe.getAttribute('src')).toBe(FRAME_URL);
    expect(report.iframe.getAttribute('sandbox')).toBe('allow-scripts');
    expect(report.iframe.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(report.iframe.hasAttribute('srcdoc')).toBe(false);
  });

  it('sends the report document once the frame has no network and the page does', async () => {
    const { isolated, posted, onError } = mount();

    await isolated();

    const [[message, target]] = posted('mount');
    expect(target).toBe('*');
    expect(message.srcdoc).toContain('Content-Security-Policy');
    expect(message.srcdoc).toContain('<p>report</p>');
    expect(onError).not.toHaveBeenCalled();
  });

  it.each([
    ['the frame can reach the network', { type: 'probe', candidates: 2 }, 1],
    ['the frame check failed', { type: 'probe', candidates: 0, error: 'TypeError' }, 1],
    ['the page itself shows no WebRTC to compare with', { type: 'probe', candidates: 0 }, 0],
  ])('refuses to run the report when %s', async (_, probe, control) => {
    const { report, fromFrame, resolveControl, postMessage, onError, container } = mount();

    fromFrame(probe);
    resolveControl(control);
    await flush();

    expect(postMessage).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/Chrome or Edge/) }));
    expect(container.contains(report.iframe)).toBe(false);
  });

  it.each([
    ['an older Chromium', 157],
    ['a browser that is not Chromium', null],
  ])('refuses without loading or checking anything in %s', (_, version) => {
    const container = document.createElement('div');
    const onError = vi.fn();
    const countLocalCandidates = vi.fn();

    mountReport(container, '<p>report</p>', {
      frameUrl: FRAME_URL,
      onError,
      countLocalCandidates,
      chromiumVersion: version,
    });

    expect(container.querySelector('iframe')).toBeNull();
    expect(countLocalCandidates).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/Chrome or Edge/) }));
  });

  it('refuses when the frame never reports its check', async () => {
    vi.useFakeTimers();
    const { resolveControl, postMessage, onError } = mount({ timeoutMs: 5000 });
    resolveControl(1);

    await vi.advanceTimersByTimeAsync(5000);

    expect(postMessage).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/didn't load/) }));
  });

  it('ignores messages that are not from its frame', async () => {
    const { fromFrame, resolveControl, postMessage } = mount();

    fromFrame({ type: 'probe', candidates: 0 }, window);
    resolveControl(1);
    await flush();

    expect(postMessage).not.toHaveBeenCalled();
  });

  it('holds issues until the report is sent, then posts the latest', async () => {
    const { report, isolated, posted } = mount();

    report.sendIssues([{ key: 'A-1' }]);
    report.sendIssues([{ key: 'A-2' }]);
    await isolated();

    expect(posted('issues')).toEqual([[{ type: 'issues', bridge: '1', issues: [{ key: 'A-2' }] }, '*']]);
  });

  it('posts new issues straight away once the report is sent', async () => {
    const { report, isolated, posted } = mount();
    await isolated();

    report.sendIssues([{ key: 'A-1' }]);

    expect(posted('issues')).toEqual([[{ type: 'issues', bridge: '1', issues: [{ key: 'A-1' }] }, '*']]);
  });

  it('stops sending once the frame says the report tried to navigate', async () => {
    const { report, isolated, fromFrame, posted, onError } = mount();
    await isolated();

    fromFrame({ type: 'stopped' });
    report.sendIssues([{ key: 'A-1' }]);

    expect(posted('issues')).toEqual([]);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/tried to leave/) }));
  });

  it('stops sending if the frame page itself is replaced', async () => {
    const { report, isolated, posted, onError } = mount();
    await isolated();

    report.iframe.dispatchEvent(new Event('load'));
    report.iframe.dispatchEvent(new Event('load'));
    report.sendIssues([{ key: 'A-1' }]);

    expect(posted('issues')).toEqual([]);
    expect(onError).toHaveBeenCalled();
  });

  it('reports a post that fails instead of throwing', async () => {
    const { report, isolated, postMessage, onError } = mount();
    await isolated();
    postMessage.mockImplementation(() => {
      throw new Error('DataCloneError');
    });

    report.sendIssues([{ key: 'A-1' }]);

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'DataCloneError' }));
  });

  it('removes the frame and stops listening on destroy', async () => {
    const { container, report, fromFrame, resolveControl, postMessage } = mount();

    report.destroy();
    fromFrame({ type: 'probe', candidates: 0 });
    resolveControl(1);
    await flush();
    report.sendIssues([{ key: 'A-1' }]);

    expect(container.contains(report.iframe)).toBe(false);
    expect(postMessage).not.toHaveBeenCalled();
  });
});

describe('chromiumVersion', () => {
  it.each([
    [
      'Chrome',
      {
        userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.8127.108 Safari/537.36',
      },
      158,
    ],
    [
      'Edge (brands)',
      {
        userAgent: 'Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0',
        userAgentData: {
          brands: [
            { brand: 'Microsoft Edge', version: '158' },
            { brand: 'Chromium', version: '158' },
          ],
        },
      },
      158,
    ],
    ['Firefox', { userAgent: 'Mozilla/5.0 (Macintosh; rv:157.0) Gecko/20100101 Firefox/157.0' }, null],
    [
      'Safari',
      { userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15' },
      null,
    ],
    [
      'Chrome on iOS (WebKit)',
      { userAgent: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 CriOS/158.0 Mobile/15E148 Safari/604.1' },
      null,
    ],
  ])('reads %s', (_, nav, expected) => {
    expect(chromiumVersion(nav)).toBe(expected);
  });
});
