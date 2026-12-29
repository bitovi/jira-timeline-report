import type { ReportConfig } from './project';

/** What the app's Sources panel saves for a custom report; it fills in every other setting with its defaults. */
export function queryParamsFor(config: ReportConfig): string {
  const params = new URLSearchParams({
    jql: config.jql,
    loadChildren: String(Boolean(config.loadChildren)),
    childJQL: config.childJql ?? '',
    primaryReportType: 'custom',
  });
  // The app loads these for the report besides its defaults (route data `customReportFields`), as the harness does.
  if (config.fields?.length) params.set('customReportFields', JSON.stringify(config.fields));
  return params.toString();
}
