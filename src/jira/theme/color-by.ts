import type { ThemeItem } from './fetcher';

/**
 * In "Color by: Jira status" mode the three base colors describe Jira's status categories, so the
 * Theme panel and the Gantt key show different names for them. Only what's displayed changes: the
 * theme's own `label` stays the key saved colors are matched by. See
 * spec/047-status-timing-mismatch/proposal-b.md.
 */
const jiraDisplay: Record<string, { label: string; description: string }> = {
  '--complete-color': { label: 'Done', description: 'Jira status is Done' },
  '--ontrack-color': { label: 'In Progress', description: 'Jira status is In Progress' },
  '--notstarted-color': { label: 'To Do', description: 'Jira status is To Do' },
};

export function getThemeItemDisplay(
  item: Pick<ThemeItem, 'label' | 'description' | 'backgroundCssVar'>,
  colorBy: 'dates' | 'jira',
): { label: string; description: string } {
  return (
    (colorBy === 'jira' ? jiraDisplay[item.backgroundCssVar] : undefined) ?? {
      label: item.label,
      description: item.description,
    }
  );
}
