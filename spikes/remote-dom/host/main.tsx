import { createRoot } from 'react-dom/client';
import { RemoteReceiver, RemoteRootRenderer } from '@remote-dom/react/host';
import reportCode from '../dist/report-worker.js?raw';
import exampleReport from '../../../spec/045-vibe-coded-reports/examples/report.html?raw';
import { buildReportDocument } from '../../../src/report-sdk/host/document';
import { components } from './components';
import { mountFrame, type FrameVariant, type Transport } from './mount-frame';
import { EXFIL_HTTP, EXFIL_WS } from '../config.mjs';
import type { NetworkProbe } from '../report/worker';

interface SpikeState {
  status: 'loading' | 'ready' | 'error';
  error?: string;
  probeNetwork?: () => Promise<NetworkProbe>;
}

declare global {
  interface Window {
    spike: SpikeState;
  }
}

const IFRAME_ISSUES = [
  { key: 'IMP-1', fields: { Summary: 'One' } },
  { key: 'IMP-2', fields: { Summary: 'Two' } },
  { key: 'IMP-3', fields: { Summary: 'Three' } },
];

const params = new URLSearchParams(location.search);
const mode = params.get('mode') ?? 'remote-dom-worker';
const transport = (params.get('transport') ?? 'relay') as Transport;
const variant = (params.get('frame') ?? 'protected') as FrameVariant;

window.spike = { status: 'loading' };
const fail = (message: string) => Object.assign(window.spike, { status: 'error', error: message });
addEventListener('message', (event) => {
  if (event.data?.type === 'error') fail(`frame: ${event.data.message}`);
});

async function main() {
  const container = document.getElementById('report')!;
  if (mode === 'iframe') {
    const frame = await mountFrame(container, variant, { mode: 'iframe', srcdoc: buildReportDocument(exampleReport) });
    frame.postIssues(IFRAME_ISSUES);
    window.spike.status = 'ready';
    return;
  }
  const receiver = new RemoteReceiver();
  // Its own element: React clears its root container on first commit, which would remove the frame below.
  const root = container.appendChild(document.createElement('div'));
  createRoot(root).render(<RemoteRootRenderer receiver={receiver} components={components} />);
  const { thread } = await mountFrame(container, variant, { mode: 'remote-dom-worker', code: reportCode, transport });
  await thread!.imports.render(receiver.connection);
  window.spike.probeNetwork = () =>
    thread!.imports.probeNetwork({ httpUrl: `${EXFIL_HTTP}/worker-fetch`, wsUrl: EXFIL_WS });
  window.spike.status = 'ready';
}

main().catch((error) => fail(String(error)));
