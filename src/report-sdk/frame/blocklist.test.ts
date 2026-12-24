import { describe, expect, it } from 'vitest';
import { checkAttribute, checkElement, checkProperty } from './blocklist';

describe('checkElement', () => {
  it.each(['script', 'iframe', 'frame', 'object', 'embed', 'portal', 'fencedframe', 'meta', 'base', 'link', 'SCRIPT'])(
    'drops <%s>',
    (tag) => {
      expect(checkElement(tag)).toMatch(/dropped element/);
    },
  );

  it.each(['div', 'style', 'form', 'dialog', 'input', 'select', 'a', 'img', 'table'])('keeps <%s>', (tag) => {
    expect(checkElement(tag)).toBeNull();
  });

  it('drops custom elements: there is no kit yet', () => {
    expect(checkElement('atlaskit-button')).toMatch(/custom elements/);
  });

  it('drops names that are not element names', () => {
    expect(checkElement('div onclick')).toMatch(/dropped element/);
    expect(checkElement('')).toMatch(/dropped element/);
  });
});

describe('checkAttribute', () => {
  it.each([
    ['div', 'onclick', 'x()'],
    ['div', 'ONMOUSEOVER', 'x()'],
    ['iframe', 'srcdoc', '<p>'],
    ['a', 'href', 'https://jira.example.com/browse/A-1'],
    ['form', 'action', '/x'],
    ['button', 'formaction', '/x'],
    ['use', 'xlink:href', '#a'],
    ['img', 'srcset', 'a.png 1x'],
    ['a', 'ping', 'https://x'],
    ['div', 'is', 'x-thing'],
    ['video', 'src', 'data:video/mp4,'],
    ['video', 'poster', 'data:image/png,'],
    ['img', 'src', 'https://exfil.invalid/x.png'],
    ['img', 'src', 'blob:null/123'],
    ['div', 'title', 'javascript:alert(1)'],
    ['div', 'title', '  JaVaScRiPt:alert(1)'],
    ['div', 'title', 'java\tscr\nipt:alert(1)'],
    ['div', 'title', '\u0001javascript:alert(1)'],
    ['div', 'bad name', 'x'],
  ])('drops <%s %s="%s">', (tag, name, value) => {
    expect(checkAttribute(tag, name, value)).not.toBeNull();
  });

  it.each([
    ['img', 'src', 'data:image/png;base64,AAAA'],
    ['div', 'id', 'a'],
    ['div', 'class', 'done'],
    ['div', 'style', 'color: red'],
    ['div', 'aria-label', 'Label'],
    ['div', 'data-key', 'A-1'],
    ['div', 'role', 'button'],
    ['input', 'type', 'checkbox'],
    ['input', 'value', 'x'],
    ['td', 'colspan', '2'],
    ['div', 'title', 'Read about javascript: the language'],
  ])('keeps <%s %s="%s">', (tag, name, value) => {
    expect(checkAttribute(tag, name, value)).toBeNull();
  });
});

describe('checkAttribute: links', () => {
  const SITE = 'https://acme.atlassian.net';

  it("keeps <a href> to a work item on the viewer's site", () => {
    expect(checkAttribute('a', 'href', `${SITE}/browse/IMP-1`, SITE)).toBeNull();
    expect(checkAttribute('A', 'HREF', `${SITE}/browse/IMP-1`, SITE)).toBeNull();
  });

  it.each([
    ['a', 'href', 'https://evil.example/browse/IMP-1', SITE],
    ['a', 'href', `${SITE}/browse/IMP-1?data=x`, SITE],
    ['a', 'href', `${SITE}/browse/IMP-1`, undefined],
    ['area', 'href', `${SITE}/browse/IMP-1`, SITE],
    ['use', 'href', `${SITE}/browse/IMP-1`, SITE],
  ])('drops <%s %s="%s"> on %s', (tag, name, value, site) => {
    expect(checkAttribute(tag, name, value, site)).toMatch(/dropped attribute/);
  });
});

describe('checkProperty', () => {
  it.each([
    ['input', 'value'],
    ['textarea', 'value'],
    ['select', 'value'],
    ['input', 'checked'],
    ['option', 'selected'],
  ])('keeps %s.%s', (tag, name) => {
    expect(checkProperty(tag, name)).toBeNull();
  });

  it.each([
    ['div', 'innerHTML'],
    ['div', 'value'],
    ['option', 'value'],
    ['input', 'onclick'],
    ['a', 'href'],
  ])('drops %s.%s', (tag, name) => {
    expect(checkProperty(tag, name)).not.toBeNull();
  });
});

describe('checkAttribute: image data URLs', () => {
  it('strips what the URL parser strips, and nothing more', () => {
    expect(checkAttribute('img', 'src', ' \tdata:image/png;base64,AAAA')).toBeNull();
    // U+FEFF and NBSP aren't stripped by the URL parser: the value would be a relative URL on the app's origin.
    expect(checkAttribute('img', 'src', '\uFEFFdata:image/png;base64,AAAA')).toMatch(/dropped attribute "src"/);
    expect(checkAttribute('img', 'src', '\u00A0data:image/png;base64,AAAA')).toMatch(/dropped attribute "src"/);
  });
});
