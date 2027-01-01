/** The app's sample issues (what it shows logged out), rolled up with its default settings, with dates near today. */
import { REFERENCE_DATE, adjustDateStrings } from '@app/examples/bitovi-training.js';
import { buildReportInput, defaultSettings } from '../report-sdk/src/report-input';
import issues from '../../public/examples/bitovi-training.json';
import fields from '../../public/examples/bitovi-training-fields.json';
import issueTypes from '../../public/examples/bitovi-training-issue-types.json';

const DAY = 24 * 60 * 60 * 1000;
const BASE_URL = 'https://bitovi-training.atlassian.net';

export function sampleInput(now = new Date()) {
  adjustDateStrings(issues, Math.round((now.getTime() - REFERENCE_DATE.getTime()) / DAY));
  return { issues: issues as unknown[], ...buildReportInput(issues, BASE_URL, defaultSettings(issueTypes, fields)) };
}
