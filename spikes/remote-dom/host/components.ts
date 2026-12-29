import type { ComponentType } from 'react';
import { createRemoteComponentRenderer, type RemoteComponentRendererProps } from '@remote-dom/react/host';
import { ButtonAdapter } from './adapters/Button';
import { LozengeAdapter } from './adapters/Lozenge';
import { DivAdapter } from './adapters/Div';
import { warnReport } from './warn';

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
  ['div', createRemoteComponentRenderer(DivAdapter)],
]);
