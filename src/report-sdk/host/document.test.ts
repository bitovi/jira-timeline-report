import { REPORT_CSP, buildReportDocument } from './document';

describe('buildReportDocument', () => {
  it('puts the CSP and the prelude before any report markup', () => {
    const doc = buildReportDocument('<script>window.reportRan = true</script>');

    const csp = doc.indexOf(`<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">`);
    const prelude = doc.indexOf("'RTCPeerConnection'");
    const report = doc.indexOf('window.reportRan');

    expect(csp).toBeGreaterThan(0);
    expect(prelude).toBeGreaterThan(csp);
    expect(report).toBeGreaterThan(prelude);
  });

  it("drops the report's own doctype so there is only one", () => {
    const doc = buildReportDocument('  <!DOCTYPE html><p>hi</p>');

    expect(doc.match(/<!doctype html>/gi)).toHaveLength(1);
    expect(doc.startsWith('<!doctype html>')).toBe(true);
  });

  it('keeps $-patterns in report code verbatim', () => {
    const code = '<!doctype html><script>a.replace(/x/, "$\'$`$&")</script>';

    expect(buildReportDocument(code)).toContain('a.replace(/x/, "$\'$`$&")');
  });

  it('allows no network: no connect-src, nothing beyond data:/blob: for images and fonts', () => {
    expect(REPORT_CSP).toContain("default-src 'none'");
    expect(REPORT_CSP).not.toMatch(/connect-src|https?:/);
  });
});
