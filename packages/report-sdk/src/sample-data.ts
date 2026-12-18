/**
 * Sample issues for working without a token: the app's own `bitovi-training` example (the data it shows logged out),
 * with its dates moved so "today" in the data is today. Same display-name shape as live issues, fewer fields.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { REFERENCE_DATE, adjustDateStrings } from '../../../src/examples/bitovi-training.js';

const SAMPLE = fileURLToPath(new URL('../../../public/examples/bitovi-training.json', import.meta.url));
const DAY = 24 * 60 * 60 * 1000;

export function sampleIssues(now = new Date()): unknown[] {
  const issues = JSON.parse(readFileSync(SAMPLE, 'utf8'));
  adjustDateStrings(issues, Math.round((now.getTime() - REFERENCE_DATE.getTime()) / DAY));
  return issues;
}

export const SAMPLE_BASE_URL = 'https://bitovi-training.atlassian.net';
