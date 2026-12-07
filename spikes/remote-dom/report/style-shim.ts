/**
 * Remote DOM's polyfill has no `element.style`, and react-dom writes inline styles through it, so without this a
 * report's `style={…}` is silently dropped. Each element keeps a property map that is written to its `style`
 * attribute, which Remote DOM sends to the host like any other attribute. The host parses and filters that string
 * (`host/sanitize-style.ts`); nothing here is a security control.
 *
 * Install on the polyfill's `Element`: plain elements (`div`, `span`) are created as `Element`, not `HTMLElement`.
 */
const STYLES = new WeakMap<object, CSSStyleDeclaration>();

function toKebab(name: string): string {
  if (name.startsWith('--')) return name;
  if (name === 'cssFloat') return 'float';
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function createStyle(element: Element): CSSStyleDeclaration {
  const values = new Map<string, string>();
  const write = () => {
    const text = [...values].map(([name, value]) => `${name}: ${value}`).join('; ');
    if (text) element.setAttribute('style', text);
    else element.removeAttribute('style');
  };
  const api = {
    setProperty(name: string, value: unknown) {
      if (value === '' || value == null) values.delete(name);
      else values.set(name, String(value));
      write();
    },
    removeProperty(name: string) {
      const previous = values.get(name) ?? '';
      values.delete(name);
      write();
      return previous;
    },
    getPropertyValue(name: string) {
      return values.get(name) ?? '';
    },
  };
  return new Proxy(api, {
    get: (target, key) =>
      key in target
        ? target[key as keyof typeof api]
        : typeof key === 'string'
          ? (values.get(toKebab(key)) ?? '')
          : undefined,
    set: (target, key, value) => {
      if (typeof key === 'string') target.setProperty(toKebab(key), value);
      return true;
    },
  }) as unknown as CSSStyleDeclaration;
}

export function installStyleShim(ElementClass: { prototype: object }): void {
  Object.defineProperty(ElementClass.prototype, 'style', {
    configurable: true,
    get(this: Element) {
      let style = STYLES.get(this);
      if (!style) {
        style = createStyle(this);
        STYLES.set(this, style);
      }
      return style;
    },
  });
}
