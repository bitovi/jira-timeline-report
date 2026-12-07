import type { ReactNode } from 'react';
import Button from '@atlaskit/button/new';

type Appearance = 'default' | 'primary' | 'subtle' | 'warning' | 'danger' | 'discovery';
const APPEARANCES = new Set<string>(['default', 'primary', 'subtle', 'warning', 'danger', 'discovery']);

// The report's callback is called with no arguments: React's event object can't cross the thread.
export function ButtonAdapter(props: { appearance?: string; onClick?: () => unknown; children?: ReactNode }) {
  const appearance = APPEARANCES.has(props.appearance ?? '') ? (props.appearance as Appearance) : 'default';
  return (
    <Button testId="report-button" appearance={appearance} onClick={() => void props.onClick?.()}>
      {props.children}
    </Button>
  );
}
