import { REPORT_CSP } from '../src/report-sdk/host/document';
import { PROBE_MS } from '../src/report-sdk/host/mount';
import { REPORT_FRAME_PROBE_MS, serveReportFrame } from './report-frame.js';

const serve = () => {
  const res = { writeHead: vi.fn(), end: vi.fn() };
  serveReportFrame({}, res);
  return {
    headers: res.writeHead.mock.calls[0][1],
    body: res.end.mock.calls[0][0],
    status: res.writeHead.mock.calls[0][0],
  };
};

describe('serveReportFrame', () => {
  it('cuts the page, and every srcdoc frame in it, off from the network', () => {
    const { status, headers } = serve();

    expect(status).toBe(200);
    expect(headers['Connection-Allowlist']).toBe('()');
  });

  // A srcdoc report inherits this page's CSP on top of its own, so they must allow the same things.
  it('applies the report CSP', () => {
    expect(serve().headers['Content-Security-Policy']).toBe(REPORT_CSP);
  });

  it('checks the network for as long as the app does', () => {
    expect(REPORT_FRAME_PROBE_MS).toBe(PROBE_MS);
  });

  it('serves a page whose only script is inline', () => {
    const { body } = serve();

    expect(body).toMatch(/^<!doctype html>/);
    expect(body).not.toMatch(/<script[^>]+src=/);
  });
});
