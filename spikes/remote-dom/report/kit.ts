/**
 * The report's component kit. Each remote element is a placeholder the host maps to a real component
 * (`host/components.ts`); only the listed properties and events cross to the host.
 */
import { createRemoteElement, RemoteRootElement, type RemoteEvent } from '@remote-dom/core/elements';
import { createRemoteComponent } from '@remote-dom/react';

export const ButtonElement = createRemoteElement<{ appearance?: string }, {}, {}, { click(event: RemoteEvent): void }>({
  properties: { appearance: { type: String } },
  events: ['click'],
});

export const LozengeElement = createRemoteElement<{ appearance?: string }>({
  properties: { appearance: { type: String } },
});

export function defineKitElements(): void {
  if (customElements.get('ui-button')) return;
  customElements.define('ui-button', ButtonElement);
  customElements.define('ui-lozenge', LozengeElement);
  customElements.define('remote-root', RemoteRootElement);
}

export const Button = createRemoteComponent('ui-button', ButtonElement, {
  eventProps: { onClick: { event: 'click' } },
});
export const Lozenge = createRemoteComponent('ui-lozenge', LozengeElement);
