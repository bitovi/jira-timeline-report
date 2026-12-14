/**
 * What a worker report may draw in the app page (spec/045 remote-dom-worker). This file is a security
 * control: the report's code is untrusted, and this page has the app's tokens and no report CSP.
 *
 * - Kit elements (`ui-*`) map to real Atlaskit components with only known prop values.
 * - Plain HTML is limited to the tags in `HTML_TAGS` and the attributes in `HTML_ATTRIBUTES`; `style`
 *   goes through `sanitizeStyle` (no URLs, no `position: fixed`). No links, images, forms or media.
 * - Anything else is dropped with a warning.
 *
 * The container (`WorkerReport`) adds `contain: paint` so a report can't draw outside its box.
 *
 * The rules are documented for people in docs/custom-reports-worker.md; change both together
 * (components.docs.test.ts checks the tag, attribute and kit tables).
 */
import type { ComponentType, ReactNode } from 'react';

import React, { createElement } from 'react';
import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import { createRemoteComponentRenderer, type RemoteComponentRendererProps } from '@remote-dom/react/host';

import { sanitizeStyle } from '../../../../report-sdk/host';

const warned = new Set<string>();

/** Tells the report author what the host dropped, once per message. */
export function warnReport(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(`[custom report] ${message}`);
}

const pick = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

export const BUTTON_APPEARANCES = ['default', 'primary', 'subtle', 'warning', 'danger', 'discovery'] as const;
export const LOZENGE_APPEARANCES = ['default', 'inprogress', 'moved', 'new', 'removed', 'success'] as const;

// The report's callback is called with no arguments: React's event object can't cross the thread.
function ButtonAdapter(props: { appearance?: string; onClick?: () => unknown; children?: ReactNode }) {
  return (
    <Button appearance={pick(BUTTON_APPEARANCES, props.appearance, 'default')} onClick={() => void props.onClick?.()}>
      {props.children}
    </Button>
  );
}

function LozengeAdapter(props: { appearance?: string; children?: ReactNode }) {
  return <Lozenge appearance={pick(LOZENGE_APPEARANCES, props.appearance, 'default')}>{props.children}</Lozenge>;
}

/** Layout and text only. No `a`, `img`, `form`, `input`, media, `iframe`, `svg` (yet), `style` or `script`. */
export const HTML_TAGS = [
  'div',
  'span',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'em',
  'b',
  'i',
  'small',
  'code',
  'pre',
  'ul',
  'ol',
  'li',
  'br',
  'hr',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'section',
  'header',
  'footer',
] as const;

export const HTML_ATTRIBUTES = new Set(['class', 'style', 'title', 'colspan', 'rowspan', 'children']);
const VOID_TAGS = new Set(['br', 'hr']);

function htmlAdapter(tag: string) {
  const Adapter = (props: Record<string, unknown>) => {
    for (const name of Object.keys(props))
      if (!HTML_ATTRIBUTES.has(name)) warnReport(`dropped <${tag}> attribute ${name}`);
    const span = (value: unknown) => (/^\d{1,3}$/.test(String(value ?? '')) ? Number(value) : undefined);
    const safe = {
      className: typeof props.class === 'string' ? props.class : undefined,
      title: typeof props.title === 'string' ? props.title : undefined,
      style: typeof props.style === 'string' ? sanitizeStyle(props.style, warnReport) : undefined,
      colSpan: span(props.colspan),
      rowSpan: span(props.rowspan),
    };
    return createElement(tag, safe, VOID_TAGS.has(tag) ? undefined : (props.children as ReactNode));
  };
  Adapter.displayName = `Report(${tag})`;
  return Adapter;
}

type Renderer = ComponentType<RemoteComponentRendererProps>;

function Dropped({ element }: RemoteComponentRendererProps) {
  warnReport(`dropped element <${element.element}>`);
  return null;
}

/** Remote DOM throws on an element with no renderer; this drops it with a warning instead. */
class AllowlistMap extends Map<string, Renderer> {
  get(name: string): Renderer {
    return super.get(name) ?? Dropped;
  }
}

export const components = new AllowlistMap([
  ['ui-button', createRemoteComponentRenderer(ButtonAdapter, { eventProps: { onClick: { event: 'click' } } })],
  ['ui-lozenge', createRemoteComponentRenderer(LozengeAdapter)],
  ...HTML_TAGS.map((tag): [string, Renderer] => [tag, createRemoteComponentRenderer(htmlAdapter(tag))]),
]);
