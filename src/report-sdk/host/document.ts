/**
 * Builds the document a custom report runs as (spec/045). Ported from the S1 spike
 * (`spikes/vibe-reports-forge/static/src/sandbox.js`); every line here is a security control.
 * Documented in docs/custom-reports-iframe.md; update it with any change here.
 */

/**
 * The report's own CSP. No network at all (`default-src 'none'`, no `connect-src`), inline code and
 * styles only, images and fonts only from `data:`/`blob:`. `form-action` and `base-uri` close the two
 * fetch-free ways to send data or rewrite URLs.
 */
export const REPORT_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; " +
  "font-src data:; base-uri 'none'; form-action 'none'";

// WebRTC (STUN/TURN) is not covered by CSP or iframe sandboxing in any shipping browser, so it is an
// exfiltration channel (TURN usernames, DNS names of ICE servers). Chromium ignores CSP `webrtc 'block'`.
// Defense in depth: remove the APIs before report code runs, and remove nested frames as they are
// added, because a child srcdoc frame would get fresh, un-patched globals.
export const REPORT_PRELUDE = `<script>(() => {
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceCandidate',
    'RTCSessionDescription', 'RTCRtpSender', 'RTCRtpReceiver', 'RTCRtpTransceiver', 'RTCDtlsTransport',
    'RTCIceTransport', 'RTCSctpTransport', 'RTCCertificate', 'RTCEncodedAudioFrame', 'RTCEncodedVideoFrame']) {
    try { Object.defineProperty(window, k, { value: undefined, writable: false, configurable: false }); } catch {}
  }
  const strip = (n) => {
    if (n.nodeType !== 1) return;
    if (/^(IFRAME|FRAME|OBJECT|EMBED|PORTAL|FENCEDFRAME)$/.test(n.tagName)) n.remove();
    else n.querySelectorAll('iframe,frame,object,embed,portal,fencedframe').forEach((x) => x.remove());
  };
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(strip)))
    .observe(document, { childList: true, subtree: true });
})();</script>`;

/**
 * The report's HTML with the CSP `<meta>` and the prelude **prepended**, so they are the first thing
 * the parser sees, before any report markup can run. A later `<meta>` CSP in the report can only add
 * restrictions, never remove these.
 *
 * The leading doctype is removed with a replacer function rather than a string: `$'`, `` $` `` and
 * `$&` in minified report code would otherwise be read as replacement patterns.
 */
export function buildReportDocument(html: string): string {
  const body = html.replace(/^\s*<!doctype html>/i, () => '');

  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">${REPORT_PRELUDE}\n${body}`;
}
