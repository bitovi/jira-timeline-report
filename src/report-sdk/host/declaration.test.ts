import { extractWorkerCode, readFileDeclaration } from './declaration';

const manifest = (json: string) =>
  `<!doctype html><script type="application/json" id="report-manifest">${json}</script>`;

describe('readFileDeclaration', () => {
  it('reads a worker report declaration', () => {
    expect(readFileDeclaration(manifest('{"bridge":"2","render":"worker"}'))).toEqual({ render: 'worker' });
  });

  it('refuses a file with no declaration: iframe reports are shelved', () => {
    expect(() => readFileDeclaration('<!doctype html><h1>Hi</h1>')).toThrow(/iframe reports aren't supported/i);
    expect(() => readFileDeclaration(manifest('{"render":"iframe"}'))).toThrow(/iframe reports aren't supported/i);
  });

  it('asks for a rebuild of files built for the older preview', () => {
    expect(() => readFileDeclaration(manifest('{"bridge":"1","render":"remote-dom-worker"}'))).toThrow(
      /built for an older preview; rebuild it/,
    );
    expect(() => readFileDeclaration(manifest('{"bridge":"1","render":"worker"}'))).toThrow(/older preview/);
    expect(() => readFileDeclaration(manifest('{"bridge":"2","render":"remote-dom-worker"}'))).toThrow(/older preview/);
  });

  it('refuses unknown renderers, bridge versions and bad JSON', () => {
    expect(() => readFileDeclaration(manifest('{"bridge":"2","render":"canvas"}'))).toThrow(/renderer/);
    expect(() => readFileDeclaration(manifest('{"bridge":"3","render":"worker"}'))).toThrow(/bridge version/);
    expect(() => readFileDeclaration(manifest('{"render":"worker"}'))).toThrow(/bridge version/);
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
