import type { ReactNode } from 'react';
import { sanitizeStyle } from '../sanitize-style';
import { warnReport } from '../warn';

const ALLOWED = new Set(['class', 'style', 'title', 'children']);

/** A plain `div`: allowlisted attributes only, and a sanitized `style`. */
export function DivAdapter(props: { class?: string; style?: string; title?: string; children?: ReactNode }) {
  for (const name of Object.keys(props)) if (!ALLOWED.has(name)) warnReport(`dropped <div> attribute ${name}`);
  const style = typeof props.style === 'string' ? sanitizeStyle(props.style, warnReport) : undefined;
  return (
    <div className={props.class} title={props.title} style={style}>
      {props.children}
    </div>
  );
}
