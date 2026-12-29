import { describe, expect, it } from 'vitest';

import { checkCode, checkReport, formatResult } from './check';

const rules = (code: string) => checkCode(code).map((finding) => `${finding.severity}:${finding.rule}`);

const html = (code = 'reportSdk.connectReport();') =>
  '<!doctype html>\n<meta charset="utf-8">\n' +
  '<script type="application/json" id="report-manifest">{"bridge":"2","render":"worker"}</script>\n' +
  `<script type="text/plain" id="report-worker">${code}</script>\n`;

describe('checkCode', () => {
  it('passes a plain report', () => {
    const code = `
      const { root, onIssues } = reportSdk.connectReport();
      onIssues((issues, context) => {
        root.innerHTML = '<a href="' + context.baseUrl + '/browse/' + issues[0].key + '">x</a>';
        setTimeout(() => {}, 10);
        root.querySelector('a').addEventListener('click', () => {});
      });`;
    expect(checkCode(code)).toEqual([]);
  });

  it.each([
    ['fetch("https://x.atlassian.net/rest")', 'error:global:fetch'],
    ['new XMLHttpRequest()', 'error:global:XMLHttpRequest'],
    ['new WebSocket(u)', 'error:global:WebSocket'],
    ['new EventSource(u)', 'error:global:EventSource'],
    ['importScripts(u)', 'error:global:importScripts'],
    ['new Worker(u)', 'error:global:Worker'],
    ['self.fetch(u)', 'error:global:fetch'],
    ['globalThis["fetch"](u)', 'error:global:fetch'],
    ['self[name](u)', 'error:computed-global'],
    ['navigator.sendBeacon(u, d)', 'error:global:sendBeacon'],
    ['eval(code)', 'error:eval'],
    ['new Function("return 1")', 'error:function-constructor'],
    ['setTimeout("alert(1)", 1)', 'error:string-timer'],
    ['import("./x.js")', 'error:dynamic-import'],
    ['postMessage({})', 'error:post-message'],
    ['self.postMessage({})', 'error:post-message'],
  ])('flags %s', (code, rule) => {
    expect(rules(code)).toContain(rule);
  });

  it.each([
    ['root.innerHTML = "<img src=\\"https://evil.example/x.png\\">"', 'warning:external-url'],
    ['root.innerHTML = "<button onclick=\\"go()\\">go</button>"', 'warning:inline-handler'],
    ['a.href = "javascript:void 0"', 'warning:javascript-url'],
    ['root.innerHTML = `<svg viewBox="0 0 1 1"></svg>`', 'warning:svg'],
    ['root.innerHTML = "<iframe src=x></iframe>"', 'warning:iframe'],
    ['root.innerHTML = "<img alt=x>"', 'warning:image'],
    ['el.style.height = "100vh"', 'warning:viewport-height'],
  ])('warns about %s', (code, rule) => {
    expect(rules(code)).toContain(rule);
  });

  it("doesn't flag property names, object keys, declarations or Jira links", () => {
    const code = `
      const api = { fetch: 1, Worker: 2 };
      api.fetch; obj.eval; obj.postMessage;
      function f(fetch) { return 1; }
      class A { fetch() {} }
      const link = "https://bitovi.atlassian.net/browse/IMP-1";
      const ns = "http://www.w3.org/2000/svg";`;
    expect(checkCode(code)).toEqual([]);
  });

  it('gives a line and column', () => {
    expect(checkCode('const a = 1;\nfetch(a);')[0]).toMatchObject({ line: 2, column: 0 });
  });

  it('reports code it cannot parse', () => {
    expect(rules('const = ;')).toEqual(['error:parse']);
  });
});

describe('checkReport', () => {
  it("reads the file with the app's declaration parser", async () => {
    const result = await checkReport({ html: '<p>hi</p>', modules: [] });
    expect(result.ok).toBe(false);
    expect(result.findings[0]).toMatchObject({ rule: 'declaration' });
    expect(result.findings[0].message).toMatch(/Iframe reports aren't supported/);
  });

  it('passes a well-formed file with clean modules', async () => {
    const result = await checkReport({
      html: html(),
      modules: [{ id: '/me/report/src/report.ts', code: 'reportSdk.connectReport();' }],
      projectDir: '/me/report',
    });
    expect(result).toMatchObject({ ok: true, findings: [] });
  });

  it("errors on the author's code, names the file, and lowers an unknown library's findings to warnings", async () => {
    const result = await checkReport({
      html: html(),
      modules: [
        { id: '/me/report/src/report.ts', code: 'fetch(u);' },
        { id: '/me/report/node_modules/leftpad-http/index.js', code: 'fetch(u);' },
        { id: '/me/report/node_modules/react/cjs/react.production.js', code: 'fetch(u);' },
        { id: '\0commonjsHelpers.js', code: 'fetch(u);' },
      ],
      projectDir: '/me/report',
    });
    expect(result.ok).toBe(false);
    expect(result.findings).toEqual([
      expect.objectContaining({ severity: 'error', file: 'src/report.ts', rule: 'global:fetch' }),
      expect.objectContaining({ severity: 'warning', file: 'leftpad-http', rule: 'global:fetch' }),
    ]);
    expect(result.packages).toEqual([
      { name: 'leftpad-http', checked: true },
      { name: 'react', checked: false },
    ]);
    expect(formatResult(result)).toMatch(/src\/report\.ts:1:1 .*fetch/);
    expect(formatResult(result)).toMatch(/Known libraries not checked: react/);
  });

  it('refuses a file with two worker scripts', async () => {
    const result = await checkReport({
      html: html() + '<script type="text/plain" id="report-worker">x</script>',
      modules: [],
    });
    expect(result.findings).toContainEqual(expect.objectContaining({ rule: 'structure', severity: 'error' }));
  });
});
