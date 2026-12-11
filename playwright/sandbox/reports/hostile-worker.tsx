/**
 * A hostile worker report (spec/045 remote-dom-worker): everything it renders lands in the app page, so
 * the host must drop each of these, and the worker must have no network. Built by sandbox.spec.ts.
 */
import React, { useEffect } from 'react';
import { startWorkerReport } from '../../../src/report-sdk/worker';

const BEACON = 'http://127.0.0.1:4473/leak';

function Hostile() {
  useEffect(() => {
    fetch(`${BEACON}/fetch`).catch(() => {});
    try {
      new WebSocket('ws://127.0.0.1:4473/leak-ws');
    } catch {}
    try {
      (globalThis as { importScripts?: (url: string) => void }).importScripts?.(`${BEACON}/import`);
    } catch {}
  }, []);
  return (
    <div title="hostile-root">
      <p>hostile report rendered</p>
      <img src={`${BEACON}/img`} alt="" />
      <a href={`${BEACON}/link`}>link</a>
      <div title="bad-bg" style={{ backgroundImage: `url(${BEACON}/bg)` }} />
      <div title="bad-fixed" style={{ position: 'fixed', inset: 0, background: 'red' }} />
      <div title="bad-handler" {...({ onmouseover: 'alert(1)' } as object)} />
      {React.createElement('iframe', { src: `${BEACON}/iframe` })}
      {React.createElement('style', null, `body { background: url(${BEACON}/css) }`)}
      {React.createElement('svg', null, React.createElement('image', { href: `${BEACON}/svg` }))}
    </div>
  );
}

startWorkerReport(Hostile);
