import type { Theme } from '../../../jira/theme';
import type { ReportTheme } from '../../../report-sdk/types';

import { getTextColorUsingAPCA } from '../../../utils/color';

/** The theme's status colors by the status names `rolledUp` uses; the text color is the one the app pairs with each. */
export const buildReportTheme = (theme: Theme): ReportTheme =>
  Object.fromEntries(
    theme
      .filter(({ group }) => group === 'status')
      .map(({ backgroundCssVar, backgroundColor }) => [
        // `--ontrack-color` → `ontrack`: the app builds these variable names from the status.
        backgroundCssVar.replace(/^--|-color$/g, ''),
        { background: backgroundColor, text: getTextColorUsingAPCA(backgroundColor) },
      ]),
  );
