/**
 * Reading rich-text (ADF) fields, REQUIREMENTS.md §7. Deterministic: no AI, no judgment.
 */
export interface AdfNode {
  type: string;
  text?: string;
  attrs?: Record<string, any>;
  marks?: { type: string }[];
  content?: AdfNode[];
}

export interface SectionResult {
  ok: boolean;
  why: string;
  words: number;
  links: number;
  excerpt: string;
  helpLeft: boolean;
  brief: boolean;
  /** Optional and not provided: shown as "–". */
  notProvided?: boolean;
}

const PLACEHOLDER = /^\W*(tbd|tba|n\/?a|none|coming soon|todo|to be determined)\W*$/i;
const NONE_IDENTIFIED = /\b(none|no (known )?(risks?|nfrs?|requirements?|concerns?))\b/i;
const BRIEF_WORDS = 15;
const LINK_NODES = new Set(['inlineCard', 'blockCard', 'embedCard', 'mediaSingle', 'media']);

const isDoc = (value: unknown): value is AdfNode =>
  Boolean(value && typeof value === 'object' && Array.isArray((value as AdfNode).content));

/** Inline text of a node, as displayed (§7.2). */
function inlineText(node: AdfNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'mention') return String(node.attrs?.text ?? '');
  if (node.type === 'hardBreak') return ' ';
  return (node.content ?? []).map(inlineText).join(node.type === 'paragraph' || node.type === 'heading' ? '' : ' ');
}

function countLinks(node: AdfNode): number {
  let links = LINK_NODES.has(node.type) ? 1 : 0;
  if (node.type === 'text' && node.marks?.some((mark) => mark.type === 'link')) links++;
  for (const child of node.content ?? []) links += countLinks(child);
  return links;
}

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();
const wordCount = (text: string) => (collapse(text) ? collapse(text).split(' ').length : 0);

/** Top-level sections by heading, lower-cased and trimmed; repeats merged; content before the first heading ignored. */
export function splitSections(doc: unknown): Map<string, AdfNode[]> {
  const sections = new Map<string, AdfNode[]>();
  if (!isDoc(doc)) return sections;
  let current: AdfNode[] | undefined;
  for (const node of doc.content ?? []) {
    if (node.type === 'heading') {
      const name = collapse(inlineText(node)).toLowerCase();
      current = sections.get(name) ?? [];
      sections.set(name, current);
      continue;
    }
    if (!current || node.type === 'rule') continue;
    if (node.type === 'panel' && JSON.stringify(node).toLowerCase().includes('fields and workflow')) continue;
    current.push(node);
  }
  return sections;
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Removes template help sentences by text only (§7.3), longest first. */
export function removeHelpText(text: string, helpText: string[]): { text: string; removed: boolean } {
  let removed = false;
  let result = text;
  for (const sentence of [...helpText].sort((a, b) => b.length - a.length)) {
    const pattern = new RegExp(sentence.trim().split(/\s+/).map(escapeRegex).join('\\s+'), 'gi');
    const next = result.replace(pattern, ' ');
    if (next !== result) removed = true;
    result = next;
  }
  return { text: collapse(result), removed };
}

/** Non-empty cells in kept table rows (§7.4). */
function filledCells(table: AdfNode, exampleRows: string[]): number {
  let filled = 0;
  for (const row of table.content ?? []) {
    const cells = row.content ?? [];
    if (cells.length && cells.every((cell) => cell.type === 'tableHeader')) continue;
    const joined = collapse(cells.map(inlineText).join(' ')).toLowerCase();
    if (joined.includes('(example)') || exampleRows.some((label) => joined.startsWith(label.toLowerCase()))) continue;
    filled += cells.filter((cell) => collapse(inlineText(cell))).length;
  }
  return filled;
}

export interface SectionOptions {
  optional?: boolean;
  helpText: string[];
  exampleRows: string[];
}

/** The section check (§7.5). `nodes` undefined means the heading is missing. */
export function checkSection(
  nodes: AdfNode[] | undefined,
  { optional = false, helpText, exampleRows }: SectionOptions,
): SectionResult {
  if (!nodes) {
    return { ok: false, why: 'Heading removed', words: 0, links: 0, excerpt: '', helpLeft: false, brief: false };
  }
  const tables = nodes.filter((node) => node.type === 'table');
  const blocks = nodes.filter((node) => node.type !== 'table');
  const raw = blocks.map(inlineText).join(' ');
  const { text, removed } = removeHelpText(raw, helpText);
  const links = blocks.reduce((sum, node) => sum + countLinks(node), 0);
  const cells = tables.reduce((sum, table) => sum + filledCells(table, exampleRows), 0);
  const words = wordCount(text);
  const base = { words, links, excerpt: text.slice(0, 240), helpLeft: removed && words > 0, brief: false };

  if (PLACEHOLDER.test(text) || !text) {
    if (!cells && !links) {
      if (optional && NONE_IDENTIFIED.test(text)) return { ...base, ok: true, why: 'Explicitly none' };
      if (optional && !text) return { ...base, ok: false, why: 'Not provided', notProvided: true };
      return { ...base, ok: false, why: text ? `Placeholder "${text.slice(0, 20)}"` : 'Empty / template only' };
    }
  }
  if (optional && NONE_IDENTIFIED.test(text) && words < BRIEF_WORDS)
    return { ...base, ok: true, why: 'Explicitly none' };
  const ok = words > 0 || links > 0 || cells > 0;
  const brief = ok && words < BRIEF_WORDS && !links && !cells;
  return { ...base, ok, brief, why: ok ? (brief ? 'Brief' : 'Present') : 'Empty / template only' };
}

/** The whole field's text, for W3 Description (§8.1). */
export function wholeText(doc: unknown, helpText: string[] = []): { words: number; placeholder: boolean } {
  if (typeof doc === 'string') return { words: wordCount(doc), placeholder: !collapse(doc) || PLACEHOLDER.test(doc) };
  if (!isDoc(doc)) return { words: 0, placeholder: true };
  const { text } = removeHelpText((doc.content ?? []).map(inlineText).join(' '), helpText);
  return { words: wordCount(text), placeholder: !text || PLACEHOLDER.test(text) };
}
