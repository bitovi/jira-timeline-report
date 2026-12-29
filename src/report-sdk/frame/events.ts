/**
 * Event forwarding in the report frame (spec/045 § 0 row 13). Listens on the output root, in the capture phase (so
 * non-bubbling `pointerenter`/`pointerleave` are seen too), for the allowlisted types the worker says it listens
 * for, and sends a plain summary. Never the event object or a frame node: only the target's Remote DOM id and a few
 * values.
 *
 * Defaults the report can't block (its `preventDefault()` runs too late) are blocked here: a form never submits and
 * nothing is dragged out. The CSP's `form-action 'none'` backs the first.
 */
import { FORWARDED_EVENTS, type ForwardedEvent, type ForwardedEventType } from './protocol';

const FORWARDED = new Set<string>(FORWARDED_EVENTS);

export function createEventForwarder(
  root: Element,
  idOf: (node: Node) => string | undefined,
  forward: (summary: ForwardedEvent) => void,
) {
  const listening = new Set<string>();
  let seq = 0;
  // The last forwarded event that carried each control's state.
  const pending = new WeakMap<Node, number>();

  root.addEventListener('submit', (event) => event.preventDefault(), true);
  root.addEventListener('dragstart', (event) => event.preventDefault(), true);

  /** The nearest drawn element at or above `target`, and its id. */
  function drawn(target: EventTarget | null): [Node, string] | undefined {
    let node = target instanceof Node ? target : null;
    while (node && node !== root && idOf(node) === undefined) node = node.parentNode;
    return node && node !== root ? [node, idOf(node)!] : undefined;
  }

  function onEvent(event: Event) {
    const found = drawn(event.target);
    if (!found) return;
    const [node, id] = found;

    const element = node as HTMLElement & Partial<HTMLInputElement & HTMLSelectElement>;
    const name = element.localName;
    const keyboard = event as KeyboardEvent;
    const mouse = event as MouseEvent;
    const summary: ForwardedEvent = {
      seq: ++seq,
      id,
      type: event.type as ForwardedEventType,
      bubbles: event.bubbles,
      altKey: Boolean(keyboard.altKey),
      ctrlKey: Boolean(keyboard.ctrlKey),
      metaKey: Boolean(keyboard.metaKey),
      shiftKey: Boolean(keyboard.shiftKey),
    };
    if (typeof keyboard.key === 'string') summary.key = keyboard.key;
    if (typeof keyboard.code === 'string') summary.code = keyboard.code;
    if (typeof mouse.button === 'number') summary.button = mouse.button;
    const related = 'relatedTarget' in mouse ? drawn(mouse.relatedTarget) : undefined;
    if (related) summary.relatedId = related[1];
    if (name === 'input' || name === 'textarea' || name === 'select') summary.value = String(element.value);
    if (name === 'input') summary.checked = Boolean(element.checked);
    if (name === 'select') summary.selectedIndex = Number(element.selectedIndex);
    if (name === 'input' || name === 'textarea' || name === 'select') pending.set(node, summary.seq);
    forward(summary);
  }

  return {
    /** Whether control state the worker computed after event `after` reflects the user's latest input. */
    isCurrent(element: Element, after: number) {
      const control = element.localName === 'option' ? element.closest('select') : element;
      return !control || after >= (pending.get(control) ?? 0);
    },
    /** Starts forwarding these types (ignoring any not on the allowlist). Never stops: listeners are cheap. */
    listen(types: unknown) {
      if (!Array.isArray(types)) return;
      for (const type of types) {
        if (typeof type !== 'string' || !FORWARDED.has(type) || listening.has(type)) continue;
        listening.add(type);
        root.addEventListener(type, onEvent, true);
      }
    },
  };
}
