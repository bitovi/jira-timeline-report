/**
 * The worker report's component kit (spec/045 remote-dom-worker). Each remote element is a placeholder
 * the host maps to a real Atlaskit component (`src/react/reports/CustomReport/remote/components.tsx`);
 * only the listed properties and events cross to the host. Plain HTML (`div`, `table`, `span`, …) needs
 * no kit: the host renders an allowlist of tags and attributes and sanitizes `style`.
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

declare global {
  interface HTMLElementTagNameMap {
    'ui-button': InstanceType<typeof ButtonElement>;
    'ui-lozenge': InstanceType<typeof LozengeElement>;
  }
}

export function defineKitElements(): void {
  if (customElements.get('ui-button')) return;
  customElements.define('ui-button', ButtonElement);
  customElements.define('ui-lozenge', LozengeElement);
  customElements.define('remote-root', RemoteRootElement);
}

/** Atlaskit `Button`. `appearance`: default | primary | subtle | warning | danger | discovery. */
export const Button = createRemoteComponent('ui-button', ButtonElement, {
  eventProps: { onClick: { event: 'click' } },
});
/** Atlaskit `Lozenge`. `appearance`: default | inprogress | moved | new | removed | success. */
export const Lozenge = createRemoteComponent('ui-lozenge', LozengeElement);
