import type { ReactNode } from 'react';
import Lozenge from '@atlaskit/lozenge';

type Appearance = 'default' | 'inprogress' | 'moved' | 'new' | 'removed' | 'success';
const APPEARANCES = new Set<string>(['default', 'inprogress', 'moved', 'new', 'removed', 'success']);

export function LozengeAdapter(props: { appearance?: string; children?: ReactNode }) {
  const appearance = APPEARANCES.has(props.appearance ?? '') ? (props.appearance as Appearance) : 'default';
  return (
    <Lozenge testId="report-lozenge" appearance={appearance}>
      {props.children}
    </Lozenge>
  );
}
