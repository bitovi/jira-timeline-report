import { mountReport } from './mount';

const mount = (onError = vi.fn()) => {
  const container = document.createElement('div');
  document.body.append(container);
  const report = mountReport(container, '<p>report</p>', { onError });
  const postMessage = vi.spyOn(report.iframe.contentWindow!, 'postMessage');
  const load = () => report.iframe.dispatchEvent(new Event('load'));

  return { container, report, postMessage, load, onError };
};

describe('mountReport', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('mounts an opaque-origin srcdoc frame with scripts only', () => {
    const { container, report } = mount();

    expect(container.contains(report.iframe)).toBe(true);
    expect(report.iframe.getAttribute('sandbox')).toBe('allow-scripts');
    expect(report.iframe.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(report.iframe.hasAttribute('src')).toBe(false);
    expect(report.iframe.srcdoc).toContain('Content-Security-Policy');
    expect(report.iframe.srcdoc).toContain('<p>report</p>');
  });

  it('holds issues until the report has loaded, then posts the latest', () => {
    const { report, postMessage, load } = mount();

    report.sendIssues([{ key: 'A-1' }]);
    report.sendIssues([{ key: 'A-2' }]);
    expect(postMessage).not.toHaveBeenCalled();

    load();

    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({ type: 'issues', bridge: '1', issues: [{ key: 'A-2' }] }, '*');
  });

  it('posts new issues straight away once loaded', () => {
    const { report, postMessage, load } = mount();

    load();
    report.sendIssues([{ key: 'A-1' }]);

    expect(postMessage).toHaveBeenCalledWith({ type: 'issues', bridge: '1', issues: [{ key: 'A-1' }] }, '*');
  });

  it('stops sending once the frame navigates to another document', () => {
    const { report, postMessage, load, onError } = mount();

    load();
    load();
    report.sendIssues([{ key: 'A-1' }]);

    expect(postMessage).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/tried to leave/) }));
  });

  it('reports a post that fails instead of throwing', () => {
    const { report, postMessage, load, onError } = mount();
    postMessage.mockImplementation(() => {
      throw new Error('DataCloneError');
    });

    load();
    report.sendIssues([{ key: 'A-1' }]);

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'DataCloneError' }));
  });

  it('removes the frame and stops sending on destroy', () => {
    const { container, report, postMessage, load } = mount();

    load();
    report.destroy();
    report.sendIssues([{ key: 'A-1' }]);

    expect(container.contains(report.iframe)).toBe(false);
    expect(postMessage).not.toHaveBeenCalled();
  });
});
