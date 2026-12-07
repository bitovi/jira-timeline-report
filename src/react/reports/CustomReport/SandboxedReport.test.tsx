import type { MountReportOptions } from '../../../report-sdk/host';

import React from 'react';
import { act, render, screen } from '@testing-library/react';

import { SandboxedReport } from './SandboxedReport';

const fakeMount = () => {
  const report = { iframe: document.createElement('iframe'), sendIssues: vi.fn(), destroy: vi.fn() };
  let options: MountReportOptions | undefined;
  const mount = vi.fn((_container: HTMLElement, _html: string, mountOptions: MountReportOptions) => {
    options = mountOptions;
    return report;
  });
  return { mount, report, fail: (message: string) => act(() => options!.onError!(new Error(message))) };
};

describe('<SandboxedReport>', () => {
  it('runs the report through the frame page', () => {
    const { mount } = fakeMount();

    render(
      <SandboxedReport html="<p>r</p>" issues={undefined} frameUrl="https://auth.example/report-frame" mount={mount} />,
    );

    expect(mount).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      '<p>r</p>',
      expect.objectContaining({ frameUrl: 'https://auth.example/report-frame' }),
    );
  });

  it('sends the issues once they load, and again when they change', () => {
    const { mount, report } = fakeMount();
    const props = { html: '<p>r</p>', frameUrl: '/report-frame', mount };

    const { rerender } = render(<SandboxedReport {...props} issues={undefined} />);
    rerender(<SandboxedReport {...props} issues={[{ key: 'IMP-1' }]} />);
    rerender(<SandboxedReport {...props} issues={[{ key: 'IMP-2' }]} />);

    expect(report.sendIssues.mock.calls).toEqual([[[{ key: 'IMP-1' }]], [[{ key: 'IMP-2' }]]]);
  });

  it('shows why the report could not run', () => {
    const { mount, fail } = fakeMount();
    render(<SandboxedReport html="<p>r</p>" issues={[]} frameUrl="/report-frame" mount={mount} />);

    fail('Open this report in Chrome or Edge');

    expect(screen.getByText('Open this report in Chrome or Edge')).toBeInTheDocument();
  });

  it('removes the report when unmounted', () => {
    const { mount, report } = fakeMount();
    const { unmount } = render(<SandboxedReport html="<p>r</p>" issues={[]} frameUrl="/report-frame" mount={mount} />);

    unmount();

    expect(report.destroy).toHaveBeenCalled();
  });
});
