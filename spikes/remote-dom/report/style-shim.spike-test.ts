import '@remote-dom/core/polyfill';
import { describe, expect, it } from 'vitest';
import { installStyleShim } from './style-shim';

installStyleShim(globalThis.Element);

describe('installStyleShim', () => {
  it('writes camelCase properties to the style attribute', () => {
    const div = document.createElement('div');
    div.style.backgroundColor = 'red';
    div.style.zIndex = '5';
    expect(div.getAttribute('style')).toBe('background-color: red; z-index: 5');
  });

  it('keeps custom properties as written and maps cssFloat to float', () => {
    const div = document.createElement('div');
    div.style.setProperty('--gap', '4px');
    div.style.cssFloat = 'left';
    expect(div.getAttribute('style')).toBe('--gap: 4px; float: left');
    expect(div.style.getPropertyValue('--gap')).toBe('4px');
  });

  it('removes a property set to an empty string, and the attribute once none are left', () => {
    const div = document.createElement('div');
    div.style.color = 'red';
    div.style.margin = '0';
    div.style.color = '';
    expect(div.getAttribute('style')).toBe('margin: 0');
    div.style.removeProperty('margin');
    expect(div.hasAttribute('style')).toBe(false);
  });
});
