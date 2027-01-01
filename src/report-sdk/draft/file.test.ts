import { extractWorkerCode, readFileDeclaration } from '../host/declaration';
import { customReportQueryParams, draftToHtml, parseDraft, readDraftText } from './file';

const id = '0b8f3b0e-5a55-4a0c-9a53-6f3f6f0c8d11';
const config = { id, name: 'Late </script> epics', jql: 'type = Epic', loadChildren: true, fields: ['Tech Lead'] };
const text = (patch = {}) => ({ config: JSON.stringify({ ...config, ...patch }), code: 'draw()' });
const parseHtml = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('draft files', () => {
  it('published files run in the app and read back as the same draft', () => {
    const draft = { config, code: 'root.innerHTML = "<b></b>";' };
    const html = draftToHtml(draft, 'https://app.example/report-kit/shell.js');

    expect(readFileDeclaration(html)).toEqual({ render: 'worker' });
    expect(extractWorkerCode(html)).toBe(draft.code);
    expect(parseDraft(readDraftText(parseHtml(html)))).toEqual(draft);
    expect(parseHtml(html).querySelector('script[src]')?.getAttribute('src')).toMatch(/shell\.js$/);
  });

  it('code from another page cannot add elements to the published file', () => {
    const html = draftToHtml({ config, code: '"</script><script id=evil>"' }, 'x.js');

    expect(parseHtml(html).getElementById('evil')).toBeNull();
  });

  it('fills in optional settings', () => {
    expect(parseDraft(text({ loadChildren: undefined, fields: undefined })).config).toMatchObject({
      loadChildren: false,
      fields: [],
    });
  });

  it.each([
    [{ config: null, code: 'x' }, /no <script id="report-config">/],
    [{ config: '{', code: 'x' }, /isn't valid JSON/],
    [{ ...text(), code: ' ' }, /no code/],
    [text({ id: 'REPLACE' }), /must be a UUID.*for example "[0-9a-f-]{36}"/],
    [text({ jql: '' }), /"jql"/],
    [text({ fields: 'Team' }), /"fields"/],
    [text({ space: 'X' }), /unknown "space"/],
  ])('explains what is wrong: %j', (input, message) => {
    expect(() => parseDraft(input)).toThrow(message);
  });

  it('writes the query params the Sources panel would', () => {
    expect(Object.fromEntries(new URLSearchParams(customReportQueryParams(config)))).toEqual({
      jql: 'type = Epic',
      loadChildren: 'true',
      childJQL: '',
      primaryReportType: 'custom',
      customReportFields: '["Tech Lead"]',
    });
  });
});
