import type { StorageFactory } from './common';
import type { CodeBlock, Paragraph } from './adf';

import { configurationIssueTitle } from '../../shared/configurationIssue';
import { createCodeBlock } from './adf';

// Todo remove. See special logic note below
import { AllTeamData } from '../../react/SettingsSidebar/components/TeamConfiguration/components/Teams/services/team-configuration';
import { getVelocityPerSprint } from '../../react/SettingsSidebar/components/TeamConfiguration/components/Teams/shared/estimation';
//

type StorageIssueContent = Table | Paragraph | CodeBlock;

interface StorageIssue {
  id: string;
  fields: {
    Summary: string;
    Description: { content: Array<StorageIssueContent> };
  };
}

/**
 * Whether it is worth asking Jira for the configuration work item at all.
 *
 * The standalone website can be sitting in logged-out preview mode with mock data, where there is
 * no session to make the request with. The embedded hosts have no such state — the container
 * authenticates the iframe — so they answer yes unconditionally.
 */
type CanReadJira = () => boolean;

const getConfigurationIssue = async (
  jiraHelpers: Parameters<StorageFactory>[number],
  canReadJira: CanReadJira,
): Promise<StorageIssue | null> => {
  if (!canReadJira()) {
    return null;
  }

  const configurationIssues: StorageIssue[] = await jiraHelpers.fetchJiraIssuesWithJQLWithNamedFields<{
    Summary: string;
    Description: { content: Array<StorageIssueContent> };
  }>({
    jql: `summary ~ "${configurationIssueTitle()}"`,
    fields: ['summary', 'Description'],
  });

  if (!configurationIssues.length) {
    return null;
  }

  return configurationIssues[0];
};

function findTeamTable(document: any): Array<Record<'team' | 'velocity' | 'tracks' | 'sprint length', string>> | null {
  return (
    searchDocument(document, (fragment: any) => {
      if (fragment.type === 'table') {
        const headerRow = fragment.content?.[0];
        if (
          headerRow?.type === 'tableRow' &&
          headerRow.content?.some((header: any) => getTextFromWithinCell(header).toLowerCase() === 'team')
        ) {
          return matchTeamTable(fragment);
        }
      }
      return false;
    })[0] || null
  );
}

/**
 * Storage backed by a configuration work item in the user's own Jira site.
 *
 * Host-neutral by construction: the only Jira it touches is
 * `fetchJiraIssuesWithJQLWithNamedFields` and `editJiraIssueWithNamedFields`, both of which the
 * request helper has already made host-appropriate. The one host-specific question — "is there a
 * session to read with?" — is injected.
 *
 * Every key this storage handles (theme, themeFont, saved-reports, all-team-data, features,
 * reports-storage-config — plus `connect-migration`, which only the Forge host's KVS store ever
 * writes; see react/services/reports-storage/connect-migration.ts) persists together as one JSON blob in a single "configuration issue"'s Description field. Reading
 * it fresh via JQL search (`getConfigurationIssue`) on every call is unsafe in a way that silently
 * loses writes:
 *
 * 1. The write goes through `PUT /issue/:id`, but the read goes through `/search/jql`, which serves
 *    an index that can lag the write by a few seconds — a read shortly after a write can still come
 *    back with the pre-write blob.
 * 2. Two independent `update()` calls for two *different* keys (e.g. resetting the theme, then
 *    saving a report moments later) each do their own fetch → merge-in-their-own-key → write-the-
 *    whole-blob-back. If the second call's fetch happens before the first call's write has landed —
 *    or after, but the search index hasn't caught up (see #1) — its merge starts from the stale
 *    blob, so its write clobbers the first call's change in full when it lands: the second key saves
 *    correctly, but the first key reverts to whatever it was before, as if the first save never
 *    happened. This is exactly what a theme reset silently losing to a report save moments later
 *    looks like.
 *
 * Caching the issue after the first read, updating it optimistically after every write this
 * instance makes, and serializing every call through `queue` (so no two calls can be mid-flight
 * against a not-yet-updated cache at once) closes both gaps: every call after the first always
 * merges against what THIS page actually last wrote, never a re-fetched value.
 *
 * This does not protect against a second browser tab, or another user, editing the same
 * configuration issue at the same time — only against races within one loaded page, which is what
 * two settings actions in the same session actually are. Applies equally to Forge: a Forge report
 * saving its config and a settings change moments later hit the exact same race.
 */
export const createConfigurationIssueStorage =
  (canReadJira: CanReadJira): StorageFactory =>
  (jiraHelpers) => {
    let cachedIssue: StorageIssue | null | undefined;
    let queue: Promise<unknown> = Promise.resolve();

    const readIssue = async (): Promise<StorageIssue | null> => {
      if (cachedIssue === undefined) {
        cachedIssue = await getConfigurationIssue(jiraHelpers, canReadJira);
      }

      return cachedIssue;
    };

    /** Runs `fn` after every call queued before it, whether they resolved or rejected. */
    const enqueue = <TResult>(fn: () => Promise<TResult>): Promise<TResult> => {
      const result = queue.then(fn, fn);

      queue = result.then(
        () => undefined,
        () => undefined,
      );

      return result;
    };

    return {
      storageInitialized: async () => {
        const configurationIssue = await readIssue();
        return !!configurationIssue;
      },
      get: function <TData>(key: string, defaultShape: unknown = {}): Promise<TData | null> {
        return enqueue(async () => {
          const configurationIssue = await readIssue();

          if (!configurationIssue) {
            return null;
          }

          let storeContent = configurationIssue.fields.Description.content.find(
            (content) => content.type === 'codeBlock',
          );

          if (!storeContent) {
            storeContent = createCodeBlock(JSON.stringify({ [key]: defaultShape }));
          }

          const [stringifiedStore] = storeContent.content;
          const store = JSON.parse(stringifiedStore.text) as Record<string, TData>;

          return store[key];
        });
      },
      update: function <TData>(key: string, value: TData) {
        return enqueue(async () => {
          const configurationIssue = await readIssue();

          if (!configurationIssue) {
            throw new Error('[Storage Error]: update (web-app) needs a configuration issue');
          }

          let storeContent = configurationIssue.fields.Description.content.find(
            (content) => content.type === 'codeBlock',
          );

          if (!storeContent) {
            storeContent = createCodeBlock();
          }

          /**
           * Temporary special logic, see below
           */
          const teamTable = findTeamTable(configurationIssue);

          let newTeamsTable: Table | undefined;

          if (!!teamTable && key === 'all-team-data') {
            newTeamsTable = getUpdatedTeamTable(value as AllTeamData, teamTable);
          }
          /**
           * End special logic
           */

          const [stringifiedStore] = storeContent.content;
          const store = JSON.parse(stringifiedStore.text) as Record<string, TData>;

          const newContent: Array<StorageIssueContent> = [createCodeBlock(JSON.stringify({ ...store, [key]: value }))];

          /**
           * Temporary special logic, see below
           */
          if (newTeamsTable) {
            newContent.unshift(newTeamsTable);
          }
          /**
           * End special logic
           */

          const description = {
            ...configurationIssue.fields.Description,
            content: [
              ...configurationIssue.fields.Description.content.filter((content) => {
                /**
                 * Temporary special logic, see below
                 */
                if (!!newTeamsTable) {
                  return content.type !== 'codeBlock' && content.type !== 'table';
                }
                /**
                 * End special logic
                 */

                return content.type !== 'codeBlock';
              }),
              ...newContent,
            ],
          };

          await jiraHelpers.editJiraIssueWithNamedFields(configurationIssue.id, { Description: description });

          // Optimistic: the next call in (or after) this queue merges against what we just wrote,
          // instead of re-fetching a search index that may not have caught up yet.
          cachedIssue = { ...configurationIssue, fields: { ...configurationIssue.fields, Description: description } };
        });
      },
    };
  };

/**
 * The standalone website. In preview mode (logged out, mock data) there is no `accessToken` or
 * `scopeId` in localStorage, so there is nothing to authenticate a read with.
 */
export const createWebAppStorage: StorageFactory = createConfigurationIssueStorage(
  () => !!window.localStorage.getItem('accessToken') && !!window.localStorage.getItem('scopeId'),
);

/**
 * Below is special temporary logic to keep the Tabular data in sync with app data.
 * This is to allow the auto scheduler to be configured using the team configuration
 * section of the timeline reporter. For more information see
 *
 * [TR-133](https://bitovi.atlassian.net/browse/TR-133)
 */

const getUpdatedTeamTable = (
  { __GLOBAL__, ...teams }: AllTeamData,
  unformattedTeamTable: NonNullable<ReturnType<typeof findTeamTable>>,
): Table | undefined => {
  const teamTable = unformattedTeamTable?.map((team) => ({
    team: team.team,
    velocity: team.velocity,
    tracks: team.tracks,
    sprintLength: team['sprint length'],
  }));

  const teamsToSaveInTable = Object.keys(teams)
    .map((teamName) => {
      // Check if the team has some custom configuration in their defaults or epic level configuration for
      // velocity, tracks, and sprintLength
      const epicHierarchyLevel = '1';

      const formattedData = ['defaults', epicHierarchyLevel].reduce(
        (teamInfo, level) => {
          const config = teams?.[teamName]?.[level];
          const data: Partial<Record<'sprintLength' | 'velocity' | 'tracks', number>> = {};

          if (config?.sprintLength) {
            data.sprintLength = config?.sprintLength;
          }

          if (config?.tracks) {
            data.tracks = config.tracks;
          }

          // Capacity is stored per person per day now; the table still wants it per sprint.
          if (config?.pointsPerPersonDay) {
            const resolve = <TField extends 'teamMembers' | 'sprintLength'>(field: TField) =>
              config[field] ??
              teams?.[teamName]?.defaults?.[field] ??
              __GLOBAL__?.[level]?.[field] ??
              __GLOBAL__?.defaults?.[field] ??
              null;

            data.velocity = getVelocityPerSprint({
              estimateUnit: config.estimateUnit ?? teams?.[teamName]?.defaults?.estimateUnit ?? null,
              estimateTeamShare: null,
              velocityPerSprint: null,
              pointsPerPersonDay: config.pointsPerPersonDay,
              teamMembers: resolve('teamMembers'),
              sprintLength: resolve('sprintLength') ?? 10,
              tracks: null,
            });
          } else if (config?.velocityPerSprint) {
            data.velocity = config.velocityPerSprint;
          }

          return {
            ...teamInfo,
            [level]: data,
          };
        },
        {} as Record<
          'defaults' | typeof epicHierarchyLevel,
          Partial<Record<'sprintLength' | 'velocity' | 'tracks', number>>
        >,
      );

      const updates = {
        ...formattedData.defaults,
        ...formattedData[epicHierarchyLevel],
      };

      if (Object.keys(updates).length === 0) {
        return;
      }

      return {
        team: teamName,
        ...updates,
      };
    })
    .filter((team) => !!team);

  if (teamsToSaveInTable.length) {
    const teamMap: Record<
      string,
      {
        team: string;
        velocity?: string | number;
        tracks?: string | number;
        sprintLength?: string | number;
      }
    > = {};

    for (const existingTeam of teamTable) {
      teamMap[existingTeam.team] = existingTeam;
    }

    for (const newTeam of teamsToSaveInTable) {
      teamMap[newTeam.team] = newTeam;
    }

    return createTable(
      ['Team', 'Velocity', 'Tracks', 'Sprint Length'],
      Object.keys(teamMap).map((key) => [
        teamMap[key].team,
        (teamMap[key].velocity || '')?.toString(),
        (teamMap[key].tracks || '')?.toString(),
        (teamMap[key].sprintLength || '')?.toString(),
      ]),
    );
  }
};

//

interface Table {
  type: 'table';
  attrs: Record<string, string>;
  content: Array<TableRow>;
}

type TableRow = {
  type: 'tableRow';
  content: TableCell[];
};

type TableCell = {
  type: 'tableHeader' | 'tableCell';
  attrs: Record<string, unknown>;
  content: Paragraph[];
};

const createHead = (head: string[]): TableCell[] => {
  return head.map((name) => {
    return {
      type: 'tableHeader',
      attrs: {},
      content: [{ type: 'paragraph', content: [{ type: 'text', text: name, marks: [{ type: 'strong' }] }] }],
    };
  });
};

const createRowCells = (cells: string[]): TableCell[] => {
  return cells.map((value) => {
    return {
      type: 'tableCell',
      attrs: {},
      content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
    };
  });
};

const createTable = (tableHead: string[], rows: string[][]): Table => {
  return {
    type: 'table',
    attrs: {},
    content: [
      { type: 'tableRow', content: createHead(tableHead) },
      ...rows.map((row) => {
        return {
          type: 'tableRow' as const,
          content: createRowCells(row),
        };
      }),
    ],
  };
};

export function getTextFromWithinCell(cell: TableCell) {
  return cell.content
    .filter(({ type }) => type === 'paragraph')
    .map(getTextFromParagraph)
    .flat()
    .join(' ');
}

function getTextFromParagraph(p: Paragraph) {
  return p.content?.filter((text) => text.type === 'text').map((text) => text.text);
}

export function matchTeamTable(fragment: StorageIssueContent) {
  if (fragment.type !== 'table') {
    return false;
  }
  if (fragment.content[0].type !== 'tableRow') {
    return false;
  }
  const headerRow = fragment.content[0];
  const headerTitles = headerRow.content.map((header) => {
    // gets the first text from each header cell
    return getTextFromWithinCell(header).toLowerCase();
  });

  if (!headerTitles.includes('team')) {
    return false;
  }

  const records = [];

  // build objects from other table content
  for (let i = 1; i < fragment.content.length; i++) {
    let row = fragment.content[i];
    let record: Record<string, string> = {};
    // loop
    for (let c = 0; c < row.content.length; c++) {
      let name = headerTitles[c];
      let cell = row.content[c];
      record[name] = getTextFromWithinCell(cell);
    }
    records.push(record);
  }
  return records;
}

export function searchDocument<T extends object = object, U = any>(document: T, matcher: (doc: {}) => U) {
  let matches: Array<U> = [];

  // Helper function to recursively search for matches
  function recurse<T>(doc: T) {
    if (Array.isArray(doc)) {
      for (const item of doc) {
        recurse(item);
      }
    } else if (typeof doc === 'object' && doc !== null) {
      const result = matcher(doc);
      if (result) {
        matches.push(result); // Collect matching substructure
      } else {
        for (const key of Object.keys(doc)) {
          const toRecurse = doc as Record<string, any>;
          recurse(toRecurse[key]);
        }
      }
    }
  }

  recurse(document); // Start the recursive search
  return matches; // Return all matching substructures
}
