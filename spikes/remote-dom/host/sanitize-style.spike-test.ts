import { describe, expect, it, vi } from 'vitest';
import { sanitizeStyle } from './sanitize-style';

describe('sanitizeStyle', () => {
  it('keeps safe declarations as a React style object', () => {
    const warn = vi.fn();
    expect(sanitizeStyle('color: red; background-color: #fff; --gap: 4px; position: relative', warn)).toEqual({
      color: 'red',
      backgroundColor: '#fff',
      '--gap': '4px',
      position: 'relative',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('drops any value that can load a resource, in any property', () => {
    const warn = vi.fn();
    const style = sanitizeStyle(
      'background-image: url(http://x/a); cursor: url(a.cur), auto; border-image: -webkit-image-set("a.png" 1x) 30; ' +
        'list-style: image("a.png"); mask: src("a"); color: red',
      warn,
    );
    expect(style).toEqual({ color: 'red' });
    expect(warn).toHaveBeenCalledTimes(5);
    expect(warn).toHaveBeenCalledWith('dropped style background-image: url(http://x/a)');
  });

  it('drops CSS escapes, which can spell url( without the letters', () => {
    const warn = vi.fn();
    expect(sanitizeStyle('background: u\\72l(http://x)', warn)).toEqual({});
    expect(warn).toHaveBeenCalledOnce();
  });

  it('drops position: fixed', () => {
    const warn = vi.fn();
    expect(sanitizeStyle('position: fixed; inset: 0', warn)).toEqual({ inset: '0' });
    expect(warn).toHaveBeenCalledWith('dropped style position: fixed');
  });

  it('drops declarations that are not name: value', () => {
    const warn = vi.fn();
    expect(sanitizeStyle('x$y: 1; color; : red; margin: 0', warn)).toEqual({ margin: '0' });
    expect(warn).toHaveBeenCalledTimes(3);
  });
});
