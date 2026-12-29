/**
 * Draws a worker report's Remote DOM tree into the report frame's real DOM (spec/045 § 0 rows 3 and 12).
 *
 * Built on Remote DOM's `createRemoteConnection`, the primitive both of its receivers use, rather than on
 * `DOMRemoteReceiver` (an allowlist that throws on the first disallowed element, so one bad node kills the whole
 * batch; no checks on attribute values; marked deprecated) or `RemoteReceiver` (an in-memory tree we'd only diff
 * again). Each record is checked against `blocklist.ts`; anything dropped is reported through `warn` and never
 * throws. A dropped element becomes an empty comment so the worker's child indexes still line up.
 *
 * Runs only in the sandboxed frame, never in the app page. Not the only control: the frame's CSP blocks scripts,
 * inline handlers and every network load even if something slips through here.
 */
import {
  MUTATION_TYPE_INSERT_CHILD,
  MUTATION_TYPE_REMOVE_CHILD,
  MUTATION_TYPE_UPDATE_PROPERTY,
  MUTATION_TYPE_UPDATE_TEXT,
  NODE_TYPE_COMMENT,
  NODE_TYPE_ELEMENT,
  NODE_TYPE_TEXT,
  ROOT_ID,
  UPDATE_PROPERTY_TYPE_ATTRIBUTE,
  UPDATE_PROPERTY_TYPE_EVENT_LISTENER,
  type RemoteConnection,
  type RemoteMutationRecord,
  type RemoteNodeSerialization,
} from '@remote-dom/core';
import { checkAttribute, checkElement, checkProperty } from './blocklist';

export interface FrameRenderer {
  /** Passed to the worker; it calls `mutate` with Remote DOM records. */
  connection: RemoteConnection;
  nodeById(id: string): Node | undefined;
  /** The worker's id for a node this renderer drew, or `undefined` (the root, placeholders, anything else). */
  idOf(node: Node): string | undefined;
}

export interface FrameRendererOptions {
  /** Whether a control state the worker computed after forwarded event `seq` is still current for `element`. */
  isCurrent?: (element: Element, seq: number) => boolean;
  /** The viewer's Jira site, from the app's context, for `<a href>` (see `links.ts`); `undefined` until it's known. */
  linkBase?: () => string | undefined;
}

/** Distinct warnings per frame; past this, one "more were dropped" and then silence (a report can't flood the app). */
export const MAX_WARNINGS = 50;

// DevTools fetches source maps outside the page's CSP, so a `sourceMappingURL` the report writes into a <style> could
// send data out whenever a viewer has DevTools open. Text inside <style> loses those comments.
//
// The browser parses all of a <style>'s text as one string, so a comment split over several text nodes has to be caught
// too, and before the browser sees it. So the worker's text nodes are drawn as comment nodes, which aren't CSS (and keep
// the child indexes), and their joined, cleaned text goes into one text node of ours, always the last child.
const SOURCE_MAP_COMMENT = /[#@]\s*source(Mapping)?URL\s*=/gi;
const isStyle = (node: Node | null | undefined) => (node as Element | null | undefined)?.localName === 'style';

export function createFrameRenderer(
  root: Element,
  warn: (message: string) => void,
  { isCurrent = () => true, linkBase = () => undefined }: FrameRendererOptions = {},
): FrameRenderer {
  const nodes = new Map<string, Node>();
  const ids = new WeakMap<Node, string>();
  // Ids inside a dropped subtree: later records for them are ignored without another warning.
  const dropped = new Set<string>();
  // For each <style>: our text node with its CSS. `styleParts` are the comment nodes standing in for the worker's text.
  const styleSheets = new WeakMap<Node, Text>();
  const styleParts = new WeakSet<Node>();
  const warned = new Set<string>();

  const report = (message: string) => {
    if (warned.has(message) || warned.size > MAX_WARNINGS) return;
    warned.add(message);
    warn(warned.size > MAX_WARNINGS ? 'more drawing warnings were dropped' : message);
  };

  const parentFor = (id: string): Node | undefined => (id === ROOT_ID ? root : nodes.get(id));

  const register = (id: string, node: Node) => {
    nodes.set(id, node);
    ids.set(node, id);
  };

  const forget = (node: Node) => {
    const id = ids.get(node);
    if (id !== undefined) nodes.delete(id);
    node.childNodes.forEach(forget);
  };

  const markDropped = (node: RemoteNodeSerialization) => {
    dropped.add(node.id);
    if (node.type === NODE_TYPE_ELEMENT) node.children?.forEach(markDropped);
  };

  /** Rewrites a <style>'s CSS from the worker's text; call after any change to its children. No-op for other nodes. */
  function updateStyleSheet(parent: Node | null) {
    const sheet = parent && styleSheets.get(parent);
    if (!sheet) return;
    const css = Array.from(parent.childNodes)
      .filter((child) => styleParts.has(child))
      .map((child) => (child as Comment).data)
      .join('')
      .replace(SOURCE_MAP_COMMENT, '# removed=');
    if (sheet.data !== css) sheet.data = css;
  }

  function setAttribute(element: Element, name: string, value: unknown) {
    if (value == null) {
      if (element.hasAttribute(name)) element.removeAttribute(name);
      return;
    }
    const problem = checkAttribute(element.localName, name, String(value), linkBase());
    if (problem) return report(problem);
    element.setAttribute(name, String(value));
  }

  function setProperty(element: Element, name: string, value: unknown) {
    const problem = checkProperty(element.localName, name);
    if (problem) return report(problem);
    let state = value;
    if (state && typeof state === 'object' && 'seq' in state) {
      const { value: current, seq } = state as { value: unknown; seq: unknown };
      if (!isCurrent(element, Number(seq))) return;
      state = current;
    }
    if (name === 'noSelection') {
      if (state) (element as HTMLSelectElement).selectedIndex = -1;
      return;
    }
    const control = element as unknown as Record<string, unknown>;
    const next = name === 'value' ? String(state ?? '') : Boolean(state);
    if (control[name] !== next) control[name] = next;
  }

  /** Throws only for a malformed tree; the caller turns that into a warning. */
  function validate(node: RemoteNodeSerialization, seen: Set<string>) {
    if (!node || typeof node !== 'object' || typeof node.id !== 'string') throw new Error('malformed node');
    if (node.id === ROOT_ID || seen.has(node.id) || nodes.has(node.id)) throw new Error(`duplicate node id ${node.id}`);
    seen.add(node.id);
    if (node.type === NODE_TYPE_ELEMENT) {
      if (typeof node.element !== 'string' || !Array.isArray(node.children)) throw new Error('malformed element');
      node.children.forEach((child) => validate(child, seen));
    } else if (node.type !== NODE_TYPE_TEXT && node.type !== NODE_TYPE_COMMENT) {
      throw new Error('unknown node type');
    }
  }

  function build(node: RemoteNodeSerialization, parent?: Node): Node {
    if (node.type === NODE_TYPE_TEXT) {
      const inStyle = isStyle(parent);
      const text = inStyle ? document.createComment(String(node.data)) : document.createTextNode(String(node.data));
      if (inStyle) styleParts.add(text);
      register(node.id, text);
      return text;
    }
    if (node.type === NODE_TYPE_COMMENT) {
      const comment = document.createComment(String(node.data));
      register(node.id, comment);
      return comment;
    }

    const problem = checkElement(node.element);
    if (problem) {
      report(problem);
      markDropped(node);
      return document.createComment('');
    }

    const element = document.createElement(node.element.toLowerCase());
    for (const [name, value] of Object.entries(node.attributes ?? {})) setAttribute(element, name, value);
    if (node.eventListeners && Object.keys(node.eventListeners).length) {
      report('ignored event listener properties: events on plain elements are forwarded instead');
    }
    for (const child of node.children) element.append(build(child, element));
    // After the children: a `<select>` has no selection to set until it has its options.
    for (const [name, value] of Object.entries(node.properties ?? {})) setProperty(element, name, value);
    if (isStyle(element)) {
      const sheet = document.createTextNode('');
      styleSheets.set(element, sheet);
      element.append(sheet);
      updateStyleSheet(element);
    }
    register(node.id, element);
    return element;
  }

  const handlers = {
    [MUTATION_TYPE_INSERT_CHILD](parentId: string, child: RemoteNodeSerialization, index: number) {
      if (dropped.has(parentId)) return child && markDropped(child);
      const parent = parentFor(parentId);
      if (!parent) throw new Error(`unknown parent ${parentId}`);
      validate(child, new Set());
      parent.insertBefore(build(child, parent), parent.childNodes[Number(index)] ?? styleSheets.get(parent) ?? null);
      updateStyleSheet(parent);
    },
    [MUTATION_TYPE_REMOVE_CHILD](parentId: string, index: number) {
      if (dropped.has(parentId)) return;
      const parent = parentFor(parentId);
      const child = parent?.childNodes[Number(index)];
      if (!parent || !child || child === styleSheets.get(parent))
        throw new Error(`nothing to remove at ${parentId}[${index}]`);
      forget(child);
      child.remove();
      updateStyleSheet(parent);
    },
    [MUTATION_TYPE_UPDATE_TEXT](id: string, data: string) {
      if (dropped.has(id)) return;
      const node = nodes.get(id);
      if (!node || (node.nodeType !== Node.TEXT_NODE && node.nodeType !== Node.COMMENT_NODE)) {
        throw new Error(`no text node ${id}`);
      }
      (node as CharacterData).data = String(data);
      updateStyleSheet(node.parentNode);
    },
    [MUTATION_TYPE_UPDATE_PROPERTY](id: string, name: string, value: unknown, type?: number) {
      if (dropped.has(id)) return;
      const node = nodes.get(id);
      if (!node || node.nodeType !== Node.ELEMENT_NODE) throw new Error(`no element ${id}`);
      if (type === UPDATE_PROPERTY_TYPE_EVENT_LISTENER) {
        return report('ignored event listener properties: events on plain elements are forwarded instead');
      }
      if (type === UPDATE_PROPERTY_TYPE_ATTRIBUTE) return setAttribute(node as Element, String(name), value);
      setProperty(node as Element, String(name), value);
    },
  } as Record<number, (...args: any[]) => void>;

  const connection: RemoteConnection = {
    mutate(records: readonly RemoteMutationRecord[]) {
      if (!Array.isArray(records)) return report('ignored malformed drawing update');
      for (const record of records) {
        try {
          const [type, ...args] = record as unknown as [number, ...unknown[]];
          const handler = handlers[type];
          if (!handler) throw new Error('unknown record type');
          handler(...args);
        } catch (error) {
          report(`ignored drawing update: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    },
    call() {
      throw new Error('Report elements have no methods to call.');
    },
  };

  return {
    connection,
    nodeById: (id) => nodes.get(id),
    idOf: (node) => ids.get(node),
  };
}
