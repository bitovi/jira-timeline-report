import '@remote-dom/core/polyfill';
import { describe, expect, it, vi } from 'vitest';
import { installFormControls, setControlState } from './form-controls';

const mirror = vi.fn();
const remember = vi.fn();
installFormControls(globalThis.Element, {
  mirror: (element, name, value) => mirror(element.localName, name, value),
  remember: (element, name, value) => remember(element.localName, name, value),
});

const select = (...values: string[]) => {
  const element = document.createElement('select');
  for (const value of values) {
    const option = document.createElement('option');
    option.setAttribute('value', value);
    option.textContent = value.toUpperCase();
    element.append(option);
  }
  return element;
};

describe('installFormControls', () => {
  it('keeps an input value, mirrored to the frame, starting from the value attribute', () => {
    const input = document.createElement('input');
    input.setAttribute('value', 'start');
    expect(input.value).toBe('start');

    mirror.mockClear();
    input.value = 'typed';

    expect(input.value).toBe('typed');
    expect(mirror).toHaveBeenCalledWith('input', 'value', 'typed');
  });

  it('does not mirror a value that came from the frame', () => {
    const input = document.createElement('input');
    mirror.mockClear();

    setControlState(input, { value: 'from frame', checked: true });

    expect(input.value).toBe('from frame');
    expect(input.checked).toBe(true);
    expect(mirror).not.toHaveBeenCalled();
    expect(remember).toHaveBeenCalledWith('input', 'value', 'from frame');
  });

  it('maps defaultValue, defaultChecked and type to attributes', () => {
    const input = document.createElement('input');
    input.defaultValue = 'd';
    input.defaultChecked = true;
    expect(input.getAttribute('value')).toBe('d');
    expect(input.hasAttribute('checked')).toBe(true);
    expect(input.type).toBe('text');
    input.type = 'CheckBox';
    expect(input.getAttribute('type')).toBe('CheckBox');
    expect(input.type).toBe('checkbox');
  });

  it('lists a select’s options, and follows the selected one', () => {
    const element = select('a', 'b', 'c');

    expect(Array.from(element.options, (option) => option.value)).toEqual(['a', 'b', 'c']);
    expect(element.selectedIndex).toBe(0);
    expect(element.value).toBe('a');

    element.options[2].selected = true;
    expect(element.selectedIndex).toBe(2);
    expect(element.value).toBe('c');
    expect(element.options[0].selected).toBe(false);

    element.value = 'b';
    expect(element.selectedIndex).toBe(1);
    expect(mirror).toHaveBeenCalledWith('option', 'selected', true);
  });

  it('selects the option the frame reports, without mirroring it back', () => {
    const element = select('a', 'b');
    mirror.mockClear();

    setControlState(element, { selectedIndex: 1 });

    expect(element.value).toBe('b');
    expect(mirror).not.toHaveBeenCalled();
  });

  it('reads an option value from its text when it has no value attribute', () => {
    const option = document.createElement('option');
    option.textContent = ' Label ';
    expect(option.value).toBe('Label');
  });

  it('reads and writes a textarea value, with its text as the default', () => {
    const textarea = document.createElement('textarea');
    textarea.textContent = 'hello';
    expect(textarea.value).toBe('hello');
    textarea.value = 'bye';
    expect(textarea.value).toBe('bye');
    expect(textarea.type).toBe('textarea');
  });
});
