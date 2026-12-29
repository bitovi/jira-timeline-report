import { describe, expect, it } from 'vitest';
import { jiraLink } from './links';

const SITE = 'https://acme.atlassian.net';

describe('jiraLink', () => {
  it.each([
    ['https://acme.atlassian.net/browse/IMP-1'],
    ['https://acme.atlassian.net/browse/A_B2-42'],
    ['https://ACME.atlassian.net/browse/IMP-1'],
  ])('allows a work-item page on the viewer’s site: %s', (href) => {
    expect(jiraLink(href, SITE)).toBe(new URL(href).href);
  });

  it('allows it under a site with a trailing slash or a context path', () => {
    expect(jiraLink('https://acme.atlassian.net/browse/IMP-1', `${SITE}/`)).toBe(`${SITE}/browse/IMP-1`);
    expect(jiraLink('https://jira.acme.com/jira/browse/IMP-1', 'https://jira.acme.com/jira')).toBe(
      'https://jira.acme.com/jira/browse/IMP-1',
    );
  });

  it.each([
    ['another site', 'https://evil.atlassian.net/browse/IMP-1'],
    ['a look-alike host', 'https://acme.atlassian.net.evil.com/browse/IMP-1'],
    ['credentials', 'https://user:pw@acme.atlassian.net/browse/IMP-1'],
    ['a username alone', 'https://evil.com@acme.atlassian.net/browse/IMP-1'],
    ['http', 'http://acme.atlassian.net/browse/IMP-1'],
    ['a query', 'https://acme.atlassian.net/browse/IMP-1?data=secret'],
    ['an empty query', 'https://acme.atlassian.net/browse/IMP-1?'],
    ['a fragment', 'https://acme.atlassian.net/browse/IMP-1#secret'],
    ['another path', 'https://acme.atlassian.net/secure/ViewProfile.jspa?name=x'],
    ['a path under browse', 'https://acme.atlassian.net/browse/IMP-1/extra'],
    ['dot segments out of browse', 'https://acme.atlassian.net/browse/../rest/api/3/myself'],
    ['an encoded slash', 'https://acme.atlassian.net/browse/IMP-1%2F..%2Frest'],
    ['a lower-case key', 'https://acme.atlassian.net/browse/imp-1'],
    ['a zero issue number', 'https://acme.atlassian.net/browse/IMP-0'],
    ['a key too long to be a key', `https://acme.atlassian.net/browse/${'A'.repeat(21)}-1`],
    ['an issue number too long', 'https://acme.atlassian.net/browse/IMP-12345678901'],
    ['a relative URL', '/browse/IMP-1'],
    ['javascript:', 'javascript:alert(1)'],
    ['a data: URL', 'data:text/html,<p>'],
    ['a tab inside', 'https://acme.atlassian.net/bro\twse/IMP-1'],
    ['a leading space', ' https://acme.atlassian.net/browse/IMP-1'],
    ['a site path the link escapes', 'https://jira.acme.com/other/browse/IMP-1'],
  ])('refuses %s', (_, href) => {
    const base = href.includes('jira.acme.com') ? 'https://jira.acme.com/jira' : SITE;
    expect(jiraLink(href, base)).toBeNull();
  });

  it('refuses everything without a site, or a site that isn’t https', () => {
    expect(jiraLink(`${SITE}/browse/IMP-1`, '')).toBeNull();
    expect(jiraLink(`${SITE}/browse/IMP-1`, undefined)).toBeNull();
    expect(jiraLink('http://localhost/browse/IMP-1', 'http://localhost')).toBeNull();
    expect(jiraLink(42, SITE)).toBeNull();
  });
});
