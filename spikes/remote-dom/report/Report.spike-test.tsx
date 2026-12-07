import '@remote-dom/core/polyfill';
import '@remote-dom/react/polyfill';
import { describe, expect, it } from 'vitest';
import { createRoot } from 'react-dom/client';
import { installStyleShim } from './style-shim';
import { defineKitElements } from './kit';
import { FAKE_ISSUES, Report } from './Report';

installStyleShim(globalThis.Element);
defineKitElements();

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function mount() {
  const root = document.createElement('remote-root') as Element & { connect(connection: unknown): void };
  root.connect({ mutate() {}, call() {} });
  document.body.append(root);
  createRoot(root).render(<Report />);
  await settle();
  return root;
}

describe('Report', () => {
  it('renders one lozenge per issue and filters to blocked issues on click', async () => {
    const root = await mount();
    expect(FAKE_ISSUES.filter((issue) => issue.status === 'blocked')).toHaveLength(3);
    expect(root.querySelectorAll('ui-lozenge')).toHaveLength(10);
    const button = root.querySelector('ui-button')!;
    expect(button.textContent).toBe('Only blocked');

    button.dispatchEvent(new Event('click'));
    await settle();
    const shown = [...root.querySelectorAll('ui-lozenge')].map((lozenge) => lozenge.textContent);
    expect(shown).toHaveLength(3);
    expect(shown.every((text) => text?.endsWith('blocked'))).toBe(true);
    expect(button.textContent).toBe('Show all');
  });

  it('sends its hostile style to the host as a style attribute', async () => {
    const root = await mount();
    const bad = [...root.querySelectorAll('div')].find((div) => div.getAttribute('title') === 'bad-style')!;
    expect(bad.getAttribute('style')).toContain('position: fixed');
    expect(bad.getAttribute('style')).toContain('background-image: url(');
  });
});
