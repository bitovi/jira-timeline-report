import { extractWorkerCode, readFileDeclaration } from './declaration';

const manifest = (json: string) =>
  `<!doctype html><script type="application/json" id="report-manifest">${json}</script>`;

describe('readFileDeclaration', () => {
  it('treats a file with no declaration as an iframe report', () => {
    expect(readFileDeclaration('<!doctype html><h1>Hi</h1>')).toEqual({ render: 'iframe' });
  });

  it('reads the render mode', () => {
    expect(readFileDeclaration(manifest('{"bridge":"1","render":"remote-dom-worker"}'))).toEqual({
      render: 'remote-dom-worker',
    });
  });

  it('refuses unknown renderers, bridge versions and bad JSON', () => {
    expect(() => readFileDeclaration(manifest('{"render":"canvas"}'))).toThrow(/renderer/);
    expect(() => readFileDeclaration(manifest('{"bridge":"2"}'))).toThrow(/bridge version/);
    expect(() => readFileDeclaration(manifest('{oops'))).toThrow(/valid JSON/);
  });
});

describe('extractWorkerCode', () => {
  it('returns the worker script text without running it', () => {
    const html = `<script type="text/plain" id="report-worker">self.x = "<\\/script>" && 1 < 2;</script>`;
    expect(extractWorkerCode(html)).toBe('self.x = "<\\/script>" && 1 < 2;');
  });

  it('returns undefined when there is no code', () => {
    expect(extractWorkerCode('<p>nothing</p>')).toBeUndefined();
  });
});
