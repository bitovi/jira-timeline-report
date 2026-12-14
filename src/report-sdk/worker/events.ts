/**
 * Plain-element events (spec/045 § 0 row 13): the frame forwards a summary of each real event, and this
 * re-dispatches it on the matching fake element, so plain `addEventListener`, and React's and Preact's root
 * listeners, see an ordinary event. The SDK also tells the frame which forwarded types the report listens for, so
 * the frame doesn't send the rest.
 *
 * Events arrive after the real one has finished, so `preventDefault()` here changes nothing; the frame blocks the
 * defaults that matter itself.
 */
import { remoteId } from '@remote-dom/core/elements';
import { hooks } from '@remote-dom/core/polyfill';
import { FORWARDED_EVENTS, type ForwardedEvent } from '../frame/protocol';
import { setControlState } from './form-controls';

const FORWARDED = new Set<string>(FORWARDED_EVENTS);

/** Calls `onChange` with every forwarded type a listener has been added for, batched per microtask. */
export function trackListenedEvents(onChange: (types: string[]) => void): () => string[] {
  const types = new Set<string>();
  let queued = false;
  hooks.addEventListener = (_target, type) => {
    if (!FORWARDED.has(type) || types.has(type)) return;
    types.add(type);
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      onChange([...types]);
    });
  };
  return () => [...types];
}

function findById(root: Node, id: string): Node | undefined {
  const stack: Node[] = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (node !== root && remoteId(node) === id) return node;
    // The polyfill's text nodes have no `childNodes`.
    const children = node.childNodes ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return undefined;
}

export function dispatchForwarded(root: Node, summary: ForwardedEvent): void {
  if (!summary || typeof summary.id !== 'string' || !FORWARDED.has(summary.type)) return;
  const target = findById(root, summary.id);
  if (!target) return;

  setControlState(target as Element, summary);

  const EventClass: new (type: string, init: EventInit) => Event =
    (summary.type === 'focusin' || summary.type === 'focusout') && typeof FocusEvent === 'function'
      ? FocusEvent
      : Event;
  const event = new EventClass(summary.type, { bubbles: Boolean(summary.bubbles), cancelable: true });
  const details: Record<string, unknown> = {
    key: summary.key,
    code: summary.code,
    button: summary.button,
    altKey: Boolean(summary.altKey),
    ctrlKey: Boolean(summary.ctrlKey),
    metaKey: Boolean(summary.metaKey),
    shiftKey: Boolean(summary.shiftKey),
  };
  for (const [name, value] of Object.entries(details)) {
    if (value !== undefined) Object.defineProperty(event, name, { value, enumerable: true });
  }
  target.dispatchEvent(event);
}
