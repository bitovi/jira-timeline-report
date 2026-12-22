import type { AllTeamData, ReportTheme } from '../../../report-sdk/types';

import { useMemo } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';

import { getSimplifiedIssueHierarchy } from '../../../stateful-data/jira-data-requests';
import {
  createFullyInheritedConfig,
  getAllTeamData,
} from '../../SettingsSidebar/components/TeamConfiguration/components/Teams/services/team-configuration/team-configuration';
import { updateTeamConfigurationKeys } from '../../SettingsSidebar/components/TeamConfiguration/components/Teams/services/team-configuration/key-factory';
import { useJira } from '../../services/jira';
import { useStorage } from '../../services/storage';
import { useTheme } from '../../services/theme';
import { buildReportTheme } from './reportTheme';

/**
 * The site's theme and team settings, for a custom report's context. Both follow saves made while the report is open.
 *
 * Not `useAllTeamData`: its query also repairs saved settings, and opening a report must not write anything. This
 * query's key sits under the same prefix, so a save's `invalidateQueries` refetches it too.
 */
export function useReportSettings(): { theme: ReportTheme; teamData: AllTeamData } {
  const savedTheme = useTheme();
  const theme = useMemo(() => buildReportTheme(savedTheme), [savedTheme]);
  const storage = useStorage();
  const jira = useJira();

  const { data: teamData } = useSuspenseQuery({
    queryKey: [...updateTeamConfigurationKeys.allTeamData, 'custom-report'],
    queryFn: async () => {
      const [saved, fields, hierarchy] = await Promise.all([
        getAllTeamData(storage),
        jira.fetchJiraFields(),
        getSimplifiedIssueHierarchy({ jiraHelpers: jira, isLoggedIn: true }) as Promise<{ hierarchyLevel: number }[]>,
      ]);
      return createFullyInheritedConfig(
        saved,
        fields as never,
        hierarchy.map(({ hierarchyLevel }) => hierarchyLevel.toString()),
      );
    },
  });

  return { theme, teamData };
}
