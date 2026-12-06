/**
 * The app page's half of the report sandbox (spec/045, option F).
 *
 * A report frame can navigate itself — to a URL carrying data, or to a `blob:` document with fresh,
 * un-patched globals (WebRTC). The iframe sandbox doesn't stop that; a `frame-src` on the page that
 * hosts the frame does, because a `srcdoc` frame inherits its parent's policy. `srcdoc` itself isn't
 * fetched, so `frame-src 'none'` still lets the report load.
 *
 * Never add a host to this policy: a report could navigate itself there (e.g. GTM's `ns.html` with
 * an attacker's container).
 */
export const PAGE_FRAME_CSP = "frame-src 'none'";

const PROBE_URL = 'data:text/html,frame-src-probe';

let verified: Promise<void> | undefined;

/** Test-only: module state has to be clearable between tests. */
export const resetPageFrameCspForTests = (): void => {
  verified = undefined;
};

/**
 * Adds `frame-src 'none'` to the page (once) and resolves when the browser is seen enforcing it.
 * Rejects when it isn't: callers must then refuse to mount a report.
 *
 * Added at runtime, rather than in `index.html`, so only sessions that open a custom report get it.
 * A CSP can't be removed once applied, so after this the page blocks every new frame for the rest of
 * the session (third-party tag frames included) — accepted while custom reports are behind a flag.
 *
 * Enforcement is checked, not assumed: the probe frame's navigation must raise a `frame-src`
 * violation. Only a success is cached.
 */
export function ensurePageBlocksFrames(doc: Document = document, timeoutMs = 3000): Promise<void> {
  if (verified) return verified;

  const attempt = new Promise<void>((resolve, reject) => {
    const alreadyThere = [...doc.head.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].some(
      (meta) => meta.getAttribute('content') === PAGE_FRAME_CSP,
    );
    if (!alreadyThere) {
      const meta = doc.createElement('meta');
      meta.setAttribute('http-equiv', 'Content-Security-Policy');
      meta.setAttribute('content', PAGE_FRAME_CSP);
      doc.head.append(meta);
    }

    const probe = doc.createElement('iframe');
    probe.setAttribute('sandbox', '');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.display = 'none';

    const finish = (error?: Error) => {
      clearTimeout(timer);
      doc.removeEventListener('securitypolicyviolation', onViolation);
      probe.remove();
      if (error) reject(error);
      else resolve();
    };
    const onViolation = (event: SecurityPolicyViolationEvent) => {
      const directive = event.effectiveDirective || event.violatedDirective;
      // Matched by policy, not by `blockedURI` or target: Chromium leaves `blockedURI` empty for a
      // `data:` frame and targets the document. Any block by *this* policy proves it is enforced.
      if (directive?.startsWith('frame-src') && event.originalPolicy?.includes(PAGE_FRAME_CSP)) finish();
    };
    const timer = setTimeout(
      () => finish(new Error("This browser didn't apply the page policy that custom reports need.")),
      timeoutMs,
    );

    doc.addEventListener('securitypolicyviolation', onViolation);
    probe.src = PROBE_URL;
    doc.body.append(probe);
  });

  verified = attempt.catch((error) => {
    verified = undefined;
    throw error;
  });

  return verified;
}
