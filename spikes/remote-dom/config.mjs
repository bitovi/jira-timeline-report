// Fixed values for the Remote DOM spike (spec/045 remote-dom-worker). The host page is served on
// localhost and the frame page on 127.0.0.1, so the frame is another site, as the auth server is in production.
export const HOST_PORT = 4480;
/** Counts every HTTP request it gets: any hit during a protected run is a leak. */
export const EXFIL_HTTP_PORT = 4481;
/** Counts every TCP connection it gets (WebSocket attempts). */
export const EXFIL_TCP_PORT = 4482;

export const FRAME_ORIGIN = `http://127.0.0.1:${HOST_PORT}`;
export const EXFIL_HTTP = `http://127.0.0.1:${EXFIL_HTTP_PORT}`;
export const EXFIL_WS = `ws://127.0.0.1:${EXFIL_TCP_PORT}`;

/** The frame page with the real headers, with `Connection-Allowlist` only, and with neither (control). */
export const FRAME_PATHS = {
  protected: '/report-frame',
  'allowlist-only': '/report-frame-allowlist-only',
  unprotected: '/report-frame-unprotected',
};
