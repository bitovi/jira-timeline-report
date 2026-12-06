import { PAGE_FRAME_CSP, ensurePageBlocksFrames, resetPageFrameCspForTests } from './page-csp';

const policies = () =>
  [...document.head.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].map((meta) =>
    meta.getAttribute('content'),
  );

const violate = (effectiveDirective: string, originalPolicy = PAGE_FRAME_CSP) => {
  const event = new Event('securitypolicyviolation') as SecurityPolicyViolationEvent;
  Object.assign(event, { effectiveDirective, originalPolicy, blockedURI: '' });
  document.dispatchEvent(event);
};

describe('ensurePageBlocksFrames', () => {
  beforeEach(() => {
    resetPageFrameCspForTests();
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it("adds frame-src 'none' to the page once", async () => {
    const first = ensurePageBlocksFrames(document, 1000);
    violate('frame-src');
    await first;
    await ensurePageBlocksFrames(document, 1000);

    expect(policies()).toEqual([PAGE_FRAME_CSP]);
  });

  it('resolves only on a frame-src block by this policy, then removes the probe', async () => {
    const result = ensurePageBlocksFrames(document, 1000);
    expect(document.querySelectorAll('iframe')).toHaveLength(1);

    violate('img-src');
    violate('frame-src', 'frame-src https://other.example');
    violate('frame-src');

    await expect(result).resolves.toBeUndefined();
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
  });

  it('rejects when the browser never enforces the policy, and tries again next time', async () => {
    await expect(ensurePageBlocksFrames(document, 10)).rejects.toThrow(/didn't apply/);

    const retry = ensurePageBlocksFrames(document, 1000);
    violate('frame-src');

    await expect(retry).resolves.toBeUndefined();
    expect(policies()).toEqual([PAGE_FRAME_CSP]);
  });
});
