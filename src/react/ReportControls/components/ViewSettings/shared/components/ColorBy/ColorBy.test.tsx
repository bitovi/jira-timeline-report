import React from 'react';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

let store: Record<string, any>;
vi.mock('../../../../../../hooks/useRouteData', () => ({
  useRouteData: (key: string) => [
    store[key],
    (v: any) => {
      store[key] = v;
    },
  ],
}));

import ColorBy from './ColorBy';

beforeEach(() => {
  store = { colorBy: 'dates' };
});
afterEach(() => cleanup());

describe('<ColorBy />', () => {
  test('offers Dates and Jira status, and writes the chosen value to the route', async () => {
    render(<ColorBy />);
    expect(screen.getByText('Dates')).toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('Color by'));
    await userEvent.click(screen.getByText('Jira status'));

    expect(store.colorBy).toBe('jira');
  });
});
