/**
 * Settings for the Checkpoint Readiness report: everything REQUIREMENTS.md marks as a placeholder (§3, Appendix A).
 *
 * `REQUIREMENTS_DEFAULTS` follows the requirements as written (Workstream → Increment/Milestone → Epic, their fields
 * and workflows). `BITOVI_TRAINING` maps the same rules onto the bitovi-training demo site, which has no Workstream
 * types or lead fields: Initiative stands in for Workstream, Epic for Increment, Story for Epic. The report picks a
 * preset from the viewer's Jira site (`presetFor`), so the same file runs on either.
 */
export interface Area {
  area: string;
  executive: string;
  workstreams: string[];
}

export interface CheckpointConfig {
  presetName: string;
  /** The program all tracked work rolls up to, for the disclaimer. */
  initiativeName: string;
  /** The fixed end of the planning window, YYYY-MM-DD (§6.1). */
  windowEnd: string;
  /** Workstream keys to report on, in order. Empty: every Workstream the JQL returns. */
  trackedWorkstreams: string[];
  areas: Area[];
  exemptLabel: string;
  outOfScopeLabel: string;
  /** The KPIs plugin's issue entity property (§8.4). The app doesn't load entity properties yet: see `kpiAvailable`. */
  kpiPropertyKey: string;
  types: { outcome: string[]; workstream: string[]; increment: string[]; milestone: string[]; epic: string[] };
  /** Jira fields by display name. Every one must also be in report.config.json `fields` so the app loads it. */
  fields: {
    assignee: string;
    description: string;
    labels: string;
    businessLead: string;
    techLead: string;
    engineeringLead: string;
    execSponsor: string;
    workstreamDetails: string;
    incrementDetails: string;
    workstreamStart: string;
    workstreamEnd: string;
    incrementStart: string;
    incrementEnd: string;
    epicStart: string;
    epicDue: string;
    team: string;
    storyPoints: string;
    storyPointsMedian: string;
    storyPointsConfidence: string;
    links: string;
  };
  statuses: {
    /** Check 1 passes in these (§9). */
    approved: string[];
    /** "Not approved" but under review (Defined, Pricing, Review). */
    review: string[];
    /** Increments and Milestones are graded only in these (§6.3). */
    childGraded: string[];
    /** "Validated or later", for the green Status cell. */
    childValidatedOrLater: string[];
    /** Backlog epics: fetched, not reviewed (§11.3). */
    epicNotReady: string[];
    done: string[];
    canceled: string[];
  };
  /** Details headings (Appendix A), lower case. */
  sections: {
    workstream: { problem: string; opportunity: string; solution: string; outOfScope: string };
    increment: {
      problem: string;
      solution: string;
      outOfScope: string;
      teams: string;
      nfrs: string;
      considerations: string;
    };
  };
  /** Template help sentences removed before judging a section (§7.3). */
  helpText: string[];
  /** Labels of the template's example table rows (§7.4). */
  exampleRows: string[];
}

const HELP_TEXT = [
  'What problem are you trying to solve, and for whom?',
  'What becomes possible if we solve this, and who benefits? Describe the value in plain terms, not numbers. Provide the opportunity for different personas, if useful.',
  'What KPIs (outcomes) will you impact? When? Rank by largest impact to smallest. Table below shows 3 examples - replace them with your own measure(s) of success for the workstream.',
  'List the features, use cases, and user journeys that will be part of this Workstream.',
  'List the features, use cases, and user journeys that are explicitly out of scope for this Workstream.',
  'Expected financial investment for the Workstream. Internal labor, external labor, and non-labor. If this is sensitive, link to a private document.',
  'The reason for approval or rejection.',
  'What KPIs (outcomes) will you impact? When? Rank by largest impact to smallest. Table below shows 3 examples - replace them with your own measure(s) of success for the increment (skip this section for milestones).',
  "Define the solution with this increment's user journeys, wireframes, happy paths, and features.",
  'List the features, use cases, and user journeys that are explicitly out of scope for this increment.',
  'List the quality attributes that apply (e.g., performance, availability, security, privacy, data freshness, integration, accessibility).',
  'Risks, concerns, and other factors that have been identified. Once the Increment is in the Ready state, risks and concerns should be formally submitted as Risk / Concern work items.',
  'A list of teams and people relevant to the increment.',
];

export const REQUIREMENTS_DEFAULTS: CheckpointConfig = {
  presetName: 'requirements',
  initiativeName: 'the program',
  windowEnd: '2027-03-31',
  trackedWorkstreams: [],
  areas: [],
  exemptLabel: 'three-month-exempt',
  outOfScopeLabel: 'out-of-scope',
  kpiPropertyKey: 'kpis',
  types: {
    outcome: ['Outcome'],
    workstream: ['Workstream'],
    increment: ['Increment'],
    milestone: ['Milestone'],
    epic: ['Epic'],
  },
  fields: {
    assignee: 'Assignee',
    description: 'Description',
    labels: 'Labels',
    businessLead: 'Business Lead',
    techLead: 'Tech Lead',
    engineeringLead: 'Engineering Lead',
    execSponsor: 'Executive Sponsor',
    workstreamDetails: 'Workstream Details',
    incrementDetails: 'Increment Details',
    workstreamStart: 'Target start',
    workstreamEnd: 'Target end',
    incrementStart: 'Target start',
    incrementEnd: 'Target end',
    epicStart: 'Start date',
    epicDue: 'Due date',
    team: 'Team',
    storyPoints: 'Story points',
    storyPointsMedian: 'Story points median',
    storyPointsConfidence: 'Story points confidence',
    links: 'Linked Issues',
  },
  statuses: {
    approved: ['Approved', 'Sequenced', 'In Progress'],
    review: ['Defined', 'Pricing', 'Review'],
    childGraded: ['Validated', 'Estimated', 'Ready', 'In Progress'],
    childValidatedOrLater: ['Validated', 'Estimated', 'Ready', 'In Progress', 'Done'],
    epicNotReady: ['Not Ready'],
    done: ['Done'],
    canceled: ['Canceled', 'Cancelled'],
  },
  sections: {
    workstream: { problem: 'problem', opportunity: 'opportunity', solution: 'solution', outOfScope: 'out of scope' },
    increment: {
      problem: 'problem',
      solution: 'solution',
      outOfScope: 'out of scope',
      teams: 'teams and people',
      nfrs: 'non-functional requirements',
      considerations: 'considerations',
    },
  },
  helpText: HELP_TEXT,
  exampleRows: [],
};

/** bitovi-training: Initiative = Workstream, Epic = Increment, Story = Epic; its own workflow names. */
export const BITOVI_TRAINING: CheckpointConfig = {
  ...REQUIREMENTS_DEFAULTS,
  presetName: 'bitovi-training demo',
  initiativeName: 'Itsy Bitsy',
  types: { outcome: ['Outcome'], workstream: ['Initiative'], increment: ['Epic'], milestone: [], epic: ['Story'] },
  fields: {
    ...REQUIREMENTS_DEFAULTS.fields,
    // No Details fields on this site: the Description stands in, so its headings are checked.
    workstreamDetails: 'Description',
    incrementDetails: 'Description',
    // Epics here carry Start date / Due date, not Target start / end.
    incrementStart: 'Start date',
    incrementEnd: 'Due date',
  },
  statuses: {
    ...REQUIREMENTS_DEFAULTS.statuses,
    approved: ['Ready', 'Development', 'UAT'],
    review: ['Refined', 'Validating', 'Estimating'],
    childGraded: ['To Do', 'Development'],
    childValidatedOrLater: ['To Do', 'Development', 'Done'],
    epicNotReady: [],
  },
  areas: [
    {
      area: 'Customer experience',
      executive: 'Demo Executive A',
      workstreams: ['IMP-99', 'IMP-100', 'IMP-61', 'IMP-63'],
    },
    { area: 'Commerce', executive: 'Demo Executive B', workstreams: ['IMP-64', 'IMP-66', 'IMP-67', 'IMP-9', 'IMP-10'] },
  ],
};

/** The preset for the viewer's site. */
export function presetFor(baseUrl: string): CheckpointConfig {
  return /bitovi-training\.atlassian\.net/i.test(baseUrl) ? BITOVI_TRAINING : REQUIREMENTS_DEFAULTS;
}

/** Every field the config reads, for report.config.json `fields` (kept in step by a test). */
export const fieldsUsed = (config: CheckpointConfig) => [...new Set(Object.values(config.fields))].sort();
