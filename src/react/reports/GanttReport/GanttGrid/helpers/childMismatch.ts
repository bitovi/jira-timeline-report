import type { ChildMismatch, WorkStateName } from '../types';

const STATE_LABELS: Record<WorkStateName, string> = { done: 'Done', inprogress: 'In Progress', todo: 'To Do' };

const plural = (word: string) => (/[^aeiou]y$/.test(word) ? word.slice(0, -1) + 'ies' : word + 's');

/**
 * The tooltip's explanation of a striped bar, leading with the item's own status. `showList` says
 * whether the disagreeing children should be listed under it.
 */
export function describeChildMismatch(
  issueType: string | undefined,
  { own, children, issues }: ChildMismatch,
): { message: string; showList: boolean } {
  const self = `This ${(issueType ?? 'item').toLowerCase()} is ${STATE_LABELS[own]}`;
  const types = new Set(issues.map((issue) => issue.type));
  const singular = types.size === 1 ? [...types][0].toLowerCase() : 'child issue';
  const count = issues.length;
  const noun = count === 1 ? singular : plural(singular);

  if (children === 'done') {
    return { message: `${self}, but all its ${plural(singular)} are Done.`, showList: false };
  }
  if (own === 'done') {
    return { message: `${self}, but ${count} ${noun} ${count === 1 ? 'is' : 'are'} still open:`, showList: true };
  }
  const allInProgress = issues.every((issue) => issue.state === 'inprogress');
  const verb = allInProgress
    ? count === 1
      ? 'is In Progress'
      : 'are In Progress'
    : count === 1
      ? 'has started'
      : 'have started';
  return { message: `${self}, but ${count} of its ${plural(singular)} ${verb}:`, showList: true };
}
