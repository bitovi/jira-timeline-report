import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DraftReportBar, type DraftReportBarProps } from './DraftReportBar';

const config = {
  id: '0b8f3b0e-5a55-4a0c-9a53-6f3f6f0c8d11',
  name: 'Late epics',
  jql: 'type = Epic',
  loadChildren: false,
  fields: [],
};

const setup = (props: Partial<DraftReportBarProps> = {}) => {
  const publisher = {
    find: vi.fn(async () => undefined),
    publish: vi.fn(async () => ({ issueKey: 'RPT-1', created: true })),
  } as any;
  const all: DraftReportBarProps = {
    state: { status: 'connected', draft: { config, code: 'one()' } },
    isLoggedIn: true,
    onLogin: vi.fn(),
    onConfig: vi.fn(),
    publisher,
    ...props,
  };
  const view = render(<DraftReportBar {...all} />);
  return {
    ...all,
    rerender: (next: Partial<DraftReportBarProps>) => view.rerender(<DraftReportBar {...all} {...next} />),
  };
};

describe('<DraftReportBar>', () => {
  it('publishes only on a click, then links to the report and offers Update', async () => {
    const { publisher } = setup();
    expect(publisher.publish).not.toHaveBeenCalled();

    await userEvent.click(await screen.findByRole('button', { name: 'Publish' }));

    expect(await screen.findByRole('link', { name: 'Open the published report' })).toHaveAttribute(
      'href',
      `/?report=${config.id}`,
    );
    expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument();
  });

  it('names the report it would replace before replacing it', async () => {
    const publisher = { find: async () => ({ name: 'Original' }), publish: vi.fn() } as any;
    setup({ publisher });

    expect(await screen.findByText(/replaces the published report “Original”/)).toBeInTheDocument();
  });

  it('reloads the issues when the settings change, not when only the code does', () => {
    const { onConfig, rerender } = setup();
    rerender({ state: { status: 'connected', draft: { config: { ...config }, code: 'two()' } } });
    expect(onConfig).toHaveBeenCalledTimes(1);

    rerender({ state: { status: 'connected', draft: { config: { ...config, jql: 'type = Story' }, code: 'two()' } } });
    expect(onConfig).toHaveBeenCalledTimes(2);
  });

  it('offers sign-in instead of Publish when signed out, and shows why publishing failed', async () => {
    const first = setup({ isLoggedIn: false });
    await userEvent.click(screen.getByRole('button', { name: 'Sign in to Jira' }));
    expect(first.onLogin).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();

    first.rerender({
      isLoggedIn: true,
      publisher: {
        find: async () => undefined,
        publish: async () => Promise.reject(new Error('No Reports space')),
      } as any,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('No Reports space')).toBeInTheDocument();
  });
});
