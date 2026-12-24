/**
 * Remote DOM's polyfill has no form-control state: an `<input>` has no `value`, a `<select>` no `options`. React
 * (and most code) needs them, and forwarded events (spec/045 § 0 row 13) must carry what the user typed or picked.
 *
 * Each control keeps its state here. A report's write (`input.value = 'x'`, React's controlled inputs, `selected` on
 * an option) is mirrored to the frame as a property, which the frame applies to the real control. State that comes
 * from the frame with a forwarded event goes through `setControlState`, which writes underneath the property, so it
 * isn't echoed back (that would undo keystrokes typed meanwhile) and React's value tracker sees a change and fires
 * `onChange`, as with a real user edit.
 *
 * Not a security control: the frame decides which properties it applies (`frame/blocklist.ts`).
 */
type Mirror = (
  element: Element,
  name: 'value' | 'checked' | 'selected' | 'noSelection',
  value: string | boolean,
) => void;

export interface FormControlHooks {
  /** Sends a report's write to the frame. */
  mirror: Mirror;
  /** Records state that came from the frame as already sent, without sending it. */
  remember: Mirror;
}

interface ControlState {
  value?: string;
  checked?: boolean;
  selected?: boolean;
  /**
   * On a `<select>` the report cleared: its options at that moment. Holds only while they are the same, because the
   * browser goes back to the first option when options are added or removed.
   */
  clearedOptions?: Element[];
}

const STATE = new WeakMap<Element, ControlState>();
let hooks: FormControlHooks = { mirror: () => {}, remember: () => {} };

const state = (element: Element) => {
  let current = STATE.get(element);
  if (!current) {
    current = {};
    STATE.set(element, current);
  }
  return current;
};

const is = (element: Element, ...names: string[]) => names.includes(element.localName);

const optionsOf = (select: Element): Element[] => Array.from(select.querySelectorAll('option'));

function optionValue(option: Element): string {
  return option.getAttribute('value') ?? (option.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function isSelected(option: Element): boolean {
  return state(option).selected ?? option.hasAttribute('selected');
}

function selectedIndex(select: Element): number {
  const options = optionsOf(select);
  const index = options.findIndex(isSelected);
  if (index >= 0 || select.hasAttribute('multiple')) return index;
  const cleared = state(select).clearedOptions;
  if (cleared?.length === options.length && cleared.every((option, i) => option === options[i])) return -1;
  return options.length ? 0 : -1;
}

/** Leaves a `<select>` with nothing selected, as the browser does for an unknown `value` or `selectedIndex = -1`. */
function clearSelection(select: Element) {
  const options = optionsOf(select);
  if (!options.length) return;
  for (const option of options) {
    state(option).selected = false;
    // So that selecting it again is sent.
    hooks.remember(option, 'selected', false);
  }
  state(select).clearedOptions = options;
  // Not `selected = false` on the option: the browser would select the first one. Always sent, even if it was the last
  // thing sent, because the frame's select may have moved on since.
  hooks.remember(select, 'noSelection', false);
  hooks.mirror(select, 'noSelection', true);
}

/** Selects one option of a single-choice `<select>`, as the browser does: the others are deselected. */
function selectOption(option: Element, selected: boolean, notify: boolean) {
  const select = option.closest('select');
  if (selected && select && !select.hasAttribute('multiple')) {
    for (const other of optionsOf(select)) {
      if (other === option || !isSelected(other)) continue;
      state(other).selected = false;
      // The browser deselects the others itself, in the frame as here.
      hooks.remember(other, 'selected', false);
    }
  }
  if (selected && select && state(select).clearedOptions) {
    state(select).clearedOptions = undefined;
    // Changes nothing in the frame, but a `<select>` drawn again later must not be cleared again.
    hooks.mirror(select, 'noSelection', false);
  }
  state(option).selected = selected;
  (notify ? hooks.mirror : hooks.remember)(option, 'selected', selected);
}

function readValue(element: Element): string {
  if (is(element, 'select')) {
    const option = optionsOf(element)[selectedIndex(element)];
    return option ? optionValue(option) : '';
  }
  if (is(element, 'option')) return optionValue(element);
  const own = state(element).value;
  if (own !== undefined) return own;
  if (is(element, 'textarea')) return element.textContent ?? '';
  return element.getAttribute('value') ?? '';
}

function writeValue(element: Element, value: unknown, notify: boolean) {
  const text = value == null ? '' : String(value);
  if (is(element, 'select')) {
    const option = optionsOf(element).find((candidate) => optionValue(candidate) === text);
    if (option) selectOption(option, true, notify);
    else clearSelection(element);
    return;
  }
  if (is(element, 'input', 'textarea')) {
    if (state(element).value === text) return;
    state(element).value = text;
    (notify ? hooks.mirror : hooks.remember)(element, 'value', text);
    return;
  }
  element.setAttribute('value', text);
}

/** Applies state that came from the frame, without mirroring it back. */
export function setControlState(
  element: Element,
  { value, checked, selectedIndex: index }: { value?: string; checked?: boolean; selectedIndex?: number },
): void {
  if (is(element, 'select') && typeof index === 'number') {
    const option = optionsOf(element)[index];
    if (option) selectOption(option, true, false);
    return;
  }
  if (typeof value === 'string' && is(element, 'input', 'textarea')) writeValue(element, value, false);
  if (typeof checked === 'boolean' && is(element, 'input')) {
    state(element).checked = checked;
    hooks.remember(element, 'checked', checked);
  }
}

const booleanAttribute = (name: string) => ({
  get(this: Element) {
    return this.hasAttribute(name);
  },
  set(this: Element, on: unknown) {
    if (on) this.setAttribute(name, '');
    else this.removeAttribute(name);
  },
});

/** Installs the form-control properties on the polyfill's `Element` (plain elements are created as `Element`). */
export function installFormControls(ElementClass: { prototype: object }, formControlHooks: FormControlHooks): void {
  hooks = formControlHooks;
  const define = (name: string, descriptor: PropertyDescriptor) =>
    Object.defineProperty(ElementClass.prototype, name, { configurable: true, ...descriptor });

  define('value', {
    get(this: Element) {
      return readValue(this);
    },
    set(this: Element, value: unknown) {
      writeValue(this, value, true);
    },
  });
  define('checked', {
    get(this: Element) {
      return state(this).checked ?? this.hasAttribute('checked');
    },
    set(this: Element, on: unknown) {
      const checked = Boolean(on);
      if (state(this).checked === checked) return;
      state(this).checked = checked;
      if (is(this, 'input')) hooks.mirror(this, 'checked', checked);
    },
  });
  define('selected', {
    get(this: Element) {
      return isSelected(this);
    },
    set(this: Element, on: unknown) {
      if (is(this, 'option')) selectOption(this, Boolean(on), true);
    },
  });
  define('defaultValue', {
    get(this: Element) {
      return is(this, 'textarea') ? (this.textContent ?? '') : (this.getAttribute('value') ?? '');
    },
    set(this: Element, value: unknown) {
      if (is(this, 'textarea')) this.textContent = String(value ?? '');
      else this.setAttribute('value', String(value ?? ''));
    },
  });
  define('defaultChecked', booleanAttribute('checked'));
  define('defaultSelected', booleanAttribute('selected'));
  define('multiple', booleanAttribute('multiple'));
  define('disabled', booleanAttribute('disabled'));
  define('type', {
    get(this: Element) {
      if (is(this, 'select')) return this.hasAttribute('multiple') ? 'select-multiple' : 'select-one';
      if (is(this, 'textarea')) return 'textarea';
      const type = (this.getAttribute('type') ?? '').toLowerCase();
      if (is(this, 'input')) return type || 'text';
      if (is(this, 'button')) return type || 'submit';
      return type;
    },
    set(this: Element, value: unknown) {
      this.setAttribute('type', String(value));
    },
  });
  define('options', {
    get(this: Element) {
      return is(this, 'select') ? optionsOf(this) : undefined;
    },
  });
  define('selectedIndex', {
    get(this: Element) {
      return is(this, 'select') ? selectedIndex(this) : undefined;
    },
    set(this: Element, index: unknown) {
      if (!is(this, 'select')) return;
      const option = optionsOf(this)[Math.trunc(Number(index)) || 0];
      if (option) selectOption(option, true, true);
      else clearSelection(this);
    },
  });
  // React calls these for `autoFocus` and after some updates; the frame owns real focus.
  define('focus', { value() {} });
  define('blur', { value() {} });
}
