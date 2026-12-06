import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';

import { SandboxedReport } from './SandboxedReport';

const frame = () => document.querySelector('iframe');

describe('<SandboxedReport>', () => {
  it('mounts nothing when the page cannot block frame navigations', async () => {
    const ensurePageSafe = () => Promise.reject(new Error('no page policy'));

    render(<SandboxedReport html="<p>r</p>" issues={[]} ensurePageSafe={ensurePageSafe} />);

    expect(await screen.findByText('no page policy')).toBeInTheDocument();
    expect(frame()).toBeNull();
  });

  it('mounts the report once the page is safe and sends it the issues after it loads', async () => {
    const ensurePageSafe = () => Promise.resolve();
    const issues = [{ key: 'IMP-99' }];

    const { rerender } = render(<SandboxedReport html="<p>r</p>" issues={undefined} ensurePageSafe={ensurePageSafe} />);
    await waitFor(() => expect(frame()).not.toBeNull());
    const iframe = frame()!;
    const postMessage = vi.spyOn(iframe.contentWindow!, 'postMessage');

    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts');

    rerender(<SandboxedReport html="<p>r</p>" issues={issues} ensurePageSafe={ensurePageSafe} />);
    iframe.dispatchEvent(new Event('load'));

    expect(postMessage).toHaveBeenCalledWith({ type: 'issues', bridge: '1', issues }, '*');
  });
});
