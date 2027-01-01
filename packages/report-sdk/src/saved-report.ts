import { customReportQueryParams } from '../../../src/report-sdk/draft/file';
import type { ReportConfig } from './project';

/** What the app's Sources panel saves for a custom report; shared with publishing from the app. */
export const queryParamsFor = (config: ReportConfig): string => customReportQueryParams(config);
