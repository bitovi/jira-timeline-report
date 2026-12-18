/**
 * Scoring for the Checkpoint Readiness report: REQUIREMENTS.md §6 (scope), §8 (criteria), §9 (Checks 1–4) and §11
 * (Checks 5–7 and dependency mapping). Pure functions of the issues the app sends and a config; no network, no writes.
 *
 * One difference from the requirements' pipeline: both checkpoints are scored from the same, current data in one
 * pass. There are no snapshots or rubric versions to pair, because the report always shows what Jira says now.
 */
import { checkSection, splitSections, wholeText, type SectionResult } from './adf';
import type { CheckpointConfig } from './config';

export interface Issue {
  key: string;
  fields: Record<string, any>;
  properties?: Record<string, any>;
}

export interface CheckResult {
  ok: boolean;
  why: string;
  /** Shown as Y* (exempt). */
  starred?: boolean;
}

export interface Criterion extends CheckResult {
  id: string;
  /** Optional criterion that isn't provided: shown as "–". */
  notProvided?: boolean;
  brief?: boolean;
  /** Data the app can't load (the KPI entity property): shown as "–", not counted. */
  unavailable?: boolean;
}

export interface Child {
  key: string;
  kind: 'increment' | 'milestone';
  summary: string;
  status: string;
  start: string | null;
  end: string | null;
  inWindow: boolean;
  outOfScope: boolean;
  skipped: boolean;
  preValidated: boolean;
  graded: boolean;
  checks: Record<string, Criterion>;
  mustFailed: string[];
  defined: boolean;
  epics?: ChildEpics;
}

export interface Epic {
  key: string;
  summary: string;
  status: string;
  reviewed: boolean;
  notReady: boolean;
  gaps: { ASSIGNED: string[]; SCHEDULED: string[]; ESTIMATED: string[] };
  missing: string[];
  complete: boolean;
  blocksLinks: { id: string; key?: string }[];
}

export interface ChildEpics {
  reviewed: Epic[];
  notReady: Epic[];
  done: number;
  complete: number;
  noEpics: boolean;
}

export interface Workstream {
  key: string;
  summary: string;
  status: string;
  area: string;
  areaExec: string;
  leads: Record<string, string | null>;
  start: string | null;
  end: string | null;
  exempt: boolean;
  checks: Record<string, Criterion>;
  wMustFailed: string[];
  children: Child[];
  check1: CheckResult;
  check2: CheckResult;
  check3: CheckResult & { horizon: string | null; missingDays: number; totalDays: number };
  check4: CheckResult & { definedIncrement: string | null };
  check5: CheckResult & { epicsTotal: number; epicsOk: number };
  check6: CheckResult & { epicsTotal: number; epicsOk: number };
  check7: CheckResult & { epicsTotal: number; epicsOk: number; informational: true };
  dep: CheckResult & { links: number; epicsLinked: number; epicsTotal: number };
}

export interface Scored {
  runDate: string;
  windowEnd: string;
  workstreams: Workstream[];
  areas: { area: string; executive: string; workstreams: Workstream[] }[];
  keys: { missing: string[]; wrongType: string[]; done: string[]; canceled: string[]; unmappedArea: string[] };
  kpiAvailable: boolean;
}

// ——— field readers ———

const lower = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toLowerCase();
const inList = (status: string, list: string[]) => list.some((item) => lower(item) === lower(status));
const statusOf = (issue: Issue) => String(issue.fields.Status?.name ?? issue.fields.Status ?? '');
const typeOf = (issue: Issue) => String(issue.fields['Issue Type']?.name ?? issue.fields['Issue Type'] ?? '');
const parentOf = (issue: Issue): any => issue.fields.Parent ?? null;
const person = (value: any): string | null => (value && typeof value === 'object' ? value.displayName : null) || null;

/** The first 10 characters as an ISO date, or null (§7.6). */
export function isoDate(value: unknown): string | null {
  if (!value) return null;
  const text = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text ? null : text;
}

const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function datesCheck(start: string | null, end: string | null): Criterion {
  if (!start && !end) return { id: 'dates', ok: false, why: 'Missing target start & end' };
  if (!start) return { id: 'dates', ok: false, why: 'Missing target start' };
  if (!end) return { id: 'dates', ok: false, why: 'Missing target end' };
  if (end <= start) return { id: 'dates', ok: false, why: 'End not after start' };
  return { id: 'dates', ok: true, why: 'Dates set' };
}

/** §6.1: overlaps [runDate, windowEnd]; a missing side is open-ended; no dates is out. */
export const inWindow = (start: string | null, end: string | null, runDate: string, windowEnd: string) =>
  Boolean(start || end) && (start === null || start <= windowEnd) && (end === null || end >= runDate);

const fromSection = (id: string, result: SectionResult): Criterion => ({
  id,
  ok: result.ok,
  why: result.why,
  brief: result.brief,
  notProvided: result.notProvided,
});

// ——— KPI (§8.4) ———

export function kpiCheck(issue: Issue, key: string): Criterion {
  const property = issue.properties?.[key];
  if (property === undefined) return { id: 'I11', ok: false, why: 'No KPI assigned' };
  const assignments = Array.isArray(property?.assignments) ? property.assignments : [];
  if (!assignments.length) return { id: 'I11', ok: false, why: 'No KPI assigned (removed)' };
  if (assignments.some((a: any) => a?.target != null && a?.timing?.due != null))
    return { id: 'I11', ok: true, why: 'KPI set' };
  return { id: 'I11', ok: false, why: 'KPI incomplete (missing target/timing)' };
}

// ——— Phase 1 ———

function scoreChild(
  issue: Issue,
  kind: Child['kind'],
  config: CheckpointConfig,
  runDate: string,
  kpiAvailable: boolean,
): Child {
  const f = issue.fields;
  const { statuses, fields: names, sections, helpText, exampleRows } = config;
  const status = statusOf(issue);
  const start = isoDate(f[names.incrementStart]);
  const end = isoDate(f[names.incrementEnd]);
  const labels: string[] = Array.isArray(f[names.labels]) ? f[names.labels] : [];
  const outOfScope = labels.includes(config.outOfScopeLabel);
  const skipped = outOfScope || inList(status, statuses.done) || inList(status, statuses.canceled);
  const preValidated = !skipped && !inList(status, statuses.childGraded);
  const windowed = inWindow(start, end, runDate, config.windowEnd);

  const details = splitSections(f[names.incrementDetails]);
  const section = (name: string, optional = false) =>
    checkSection(details.get(name), { optional, helpText, exampleRows });
  const checks: Record<string, Criterion> = {};
  const s = sections.increment;
  if (kind === 'increment') {
    const missingLeads = [!person(f[names.assignee]) && 'Assignee', !person(f[names.techLead]) && 'Tech Lead'].filter(
      Boolean,
    ) as string[];
    checks.I2 = {
      id: 'I2',
      ok: !missingLeads.length,
      why: missingLeads.length ? `Missing ${missingLeads.join(', ')}` : 'Leads set',
    };
    checks.I4 = fromSection('I4', section(s.problem));
    checks.I5 = fromSection('I5', section(s.solution));
    checks.I6 = fromSection('I6', section(s.outOfScope));
    checks.I9 = fromSection('I9', section(s.teams));
    checks.I10 = { ...datesCheck(start, end), id: 'I10' };
    checks.I11 = kpiAvailable
      ? kpiCheck(issue, config.kpiPropertyKey)
      : { id: 'I11', ok: true, why: 'KPI data not loaded by this app', unavailable: true };
    checks.I7 = fromSection('I7', section(s.nfrs, true));
    checks.I8 = fromSection('I8', section(s.considerations, true));
  } else {
    checks.I5 = fromSection('I5', section(s.solution));
    checks.I10 = { ...datesCheck(start, end), id: 'I10' };
  }
  const must = kind === 'increment' ? ['I2', 'I4', 'I5', 'I6', 'I9', 'I10', 'I11'] : ['I5', 'I10'];
  const mustFailed = must.filter((id) => !checks[id].ok);
  return {
    key: issue.key,
    kind,
    summary: String(f.Summary ?? f.summary ?? ''),
    status,
    start,
    end,
    inWindow: windowed,
    outOfScope,
    skipped,
    preValidated,
    graded: windowed && !skipped && !preValidated,
    checks,
    mustFailed,
    defined: mustFailed.length === 0,
  };
}

const W_LABELS: Record<string, string> = {
  W3: 'Description',
  W6: 'Problem',
  W7: 'Opportunity',
  W9: 'Solution',
  W10: 'Out of Scope',
};

function scoreWorkstreamFields(issue: Issue, config: CheckpointConfig) {
  const f = issue.fields;
  const { fields: names, sections, helpText, exampleRows } = config;
  const leads = {
    Assignee: person(f[names.assignee]),
    'Business Lead': person(f[names.businessLead]),
    'Tech Lead': person(f[names.techLead]),
    'Exec Sponsor': person(f[names.execSponsor]),
  };
  const missingPeople = (['Assignee', 'Tech Lead', 'Exec Sponsor'] as const).filter((name) => !leads[name]);
  const description = wholeText(f[names.description], helpText);
  const parent = parentOf(issue);
  const parentType = parent?.fields?.issuetype?.name ?? parent?.fields?.['Issue Type']?.name ?? null;
  const details = splitSections(f[names.workstreamDetails]);
  const section = (name: string) => checkSection(details.get(name), { helpText, exampleRows });
  const start = isoDate(f[names.workstreamStart]);
  const end = isoDate(f[names.workstreamEnd]);
  const s = sections.workstream;
  const checks: Record<string, Criterion> = {
    W2: { id: 'W2', ok: !missingPeople.length, why: missingPeople.join(', ') },
    W3: {
      id: 'W3',
      ok: description.words > 0 && !description.placeholder,
      why: description.words ? 'Present' : 'Empty',
      brief: description.words > 0 && description.words < 15,
    },
    W4: {
      id: 'W4',
      ok: Boolean(parentType && config.types.outcome.includes(parentType)),
      why: !parent ? 'No parent' : `Parent is ${parentType ?? 'unknown'}`,
    },
    W6: fromSection('W6', section(s.problem)),
    W7: fromSection('W7', section(s.opportunity)),
    W9: fromSection('W9', section(s.solution)),
    W10: fromSection('W10', section(s.outOfScope)),
    W11: { ...datesCheck(start, end), id: 'W11' },
  };
  const missing: string[] = [];
  for (const id of ['W2', 'W3', 'W4', 'W6', 'W7', 'W9', 'W10', 'W11']) {
    const check = checks[id];
    if (check.ok) continue;
    if (id === 'W2') missing.push(...missingPeople);
    else if (id === 'W11') {
      if (check.why === 'End not after start') missing.push('Target dates (end not after start)');
      else {
        if (!start) missing.push('Target Start');
        if (!end) missing.push('Target End');
      }
    } else if (id === 'W4')
      missing.push(parent ? `Parent Outcome (parent is ${parentType ?? 'unknown'})` : 'Parent Outcome (no parent)');
    else missing.push(W_LABELS[id]);
  }
  const wMustFailed = Object.values(checks)
    .filter((check) => !check.ok)
    .map((check) => check.id);
  return { leads, checks, wMustFailed, missing, start, end };
}

function check1(status: string, wMustFailed: string[], config: CheckpointConfig): CheckResult {
  if (inList(status, config.statuses.approved)) return { ok: true, why: `Workstream status is ${status}` };
  if (inList(status, config.statuses.review)) {
    return {
      ok: false,
      why: wMustFailed.length
        ? 'Not approved; ensure Workstream fields are completed'
        : 'Not approved; ready for review, awaiting approval',
    };
  }
  return { ok: false, why: 'Not approved; ensure Workstream status is Defined if it is ready for review.' };
}

function check3(graded: Child[], exempt: boolean, runDate: string, windowEnd: string): Workstream['check3'] {
  const ends = graded.map((child) => child.end).filter((end): end is string => Boolean(end));
  const horizon = ends.length ? ends.sort().at(-1)! : null;
  const totalDays = Math.max(days(runDate, windowEnd), 0);
  const missingDays =
    horizon === null || horizon <= runDate ? totalDays : days(horizon < windowEnd ? horizon : windowEnd, windowEnd);
  const base = { horizon, missingDays, totalDays };
  if (exempt) return { ...base, ok: true, starred: true, why: 'Exempt from the 3-month scope requirement.' };
  if (horizon === null || horizon <= runDate) {
    return {
      ...base,
      ok: totalDays === 0,
      why: `No work scheduled in the next 3 months — nothing scheduled through ${windowEnd}.`,
    };
  }
  if (missingDays === 0)
    return { ...base, ok: true, why: `Scheduled through ${horizon} — covers the target date ${windowEnd}.` };
  return {
    ...base,
    ok: false,
    why: `Scheduled through ${horizon} — ${missingDays} of ${totalDays} days (~${(missingDays / 30.4).toFixed(1)} mo) short of ${windowEnd}.`,
  };
}

const MILESTONE_LABELS: Record<string, string> = { I5: 'Solution', I10: 'Target dates' };

function check4(children: Child[], graded: Child[], exempt: boolean, runDate: string): Workstream['check4'] {
  const increments = graded.filter((child) => child.kind === 'increment');
  const milestones = graded.filter((child) => child.kind === 'milestone');
  const reasons: string[] = [];
  const anchor =
    children.find(
      (child) =>
        child.kind === 'increment' &&
        !child.skipped &&
        !child.preValidated &&
        child.defined &&
        child.end &&
        child.end >= runDate,
    )?.key ?? null;

  if (!graded.length) reasons.push('No work in the next 3 months');
  const definedIncrements = increments.filter((child) => child.defined).length;
  if (definedIncrements < increments.length)
    reasons.push(`${definedIncrements} of ${increments.length} in-window Increments defined`);
  const undefinedMilestones = milestones.filter((child) => !child.defined);
  if (undefinedMilestones.length) {
    const groups = new Map<string, string[]>();
    for (const milestone of undefinedMilestones) {
      const label = `missing ${milestone.mustFailed.map((id) => MILESTONE_LABELS[id]).join(' & ')}`;
      groups.set(label, [...(groups.get(label) ?? []), milestone.key]);
    }
    const detail = [...groups].map(([label, keys]) => `${label}: ${keys.join(', ')}`).join('; ');
    reasons.push(`${undefinedMilestones.length} of ${milestones.length} in-window Milestones not defined (${detail})`);
  }
  const milestonesOnly = graded.length > 0 && !increments.length;
  if (milestonesOnly && !anchor) reasons.push('Milestones only in the window and no fully defined Increment');

  const ok = reasons.length === 0;
  let why: string;
  if (ok) {
    why = milestonesOnly
      ? `Milestones only in the window (${milestones.length}, all defined); defined Increment: ${anchor}`
      : `All ${increments.length} in-window Increments defined` +
        (milestones.length ? `; all ${milestones.length} in-window Milestones defined` : '');
  } else {
    why = reasons.join('; ') + (anchor ? `; defined Increment: ${anchor}` : '');
  }
  if (exempt) why += ' (exempt from full 3-month coverage)';
  return { ok, starred: ok && exempt, why: `${why}.`, definedIncrement: anchor };
}

// ——— Phase 2 ———

const positive = (value: unknown) => typeof value === 'number' && value > 0;
const teamName = (value: any) =>
  value && typeof value === 'object' ? value.name || value.title || null : value ? String(value) : null;

export function scoreEpic(issue: Issue, config: CheckpointConfig): Epic {
  const f = issue.fields;
  const names = config.fields;
  const status = statusOf(issue);
  const start = isoDate(f[names.epicStart]);
  const due = isoDate(f[names.epicDue]);
  const gaps = { ASSIGNED: [] as string[], SCHEDULED: [] as string[], ESTIMATED: [] as string[] };
  if (!person(f[names.assignee])) gaps.ASSIGNED.push('Assignee');
  if (!teamName(f[names.team])) gaps.ASSIGNED.push('Team');
  if (!start) gaps.SCHEDULED.push('Start date');
  if (!due) gaps.SCHEDULED.push('Due date');
  if (start && due && due <= start) gaps.SCHEDULED.push('Due date not after Start date');
  if (!positive(f[names.storyPoints])) gaps.ESTIMATED.push('Story Points');
  if (!positive(f[names.storyPointsMedian])) gaps.ESTIMATED.push('Story Points Median');
  if (!positive(f[names.storyPointsConfidence])) gaps.ESTIMATED.push('Story Points Confidence');
  const missing = [...gaps.ASSIGNED, ...gaps.SCHEDULED];
  const links: any[] = Array.isArray(f[names.links]) ? f[names.links] : [];
  const blocksLinks = links
    .filter((link) => lower(link?.type?.name) === 'blocks')
    .map((link) => ({ id: String(link.id), key: link.inwardIssue?.key ?? link.outwardIssue?.key }));
  const notReady = inList(status, config.statuses.epicNotReady);
  const reviewed = !notReady && !inList(status, config.statuses.done) && !inList(status, config.statuses.canceled);
  return {
    key: issue.key,
    summary: String(f.Summary ?? ''),
    status,
    reviewed,
    notReady,
    gaps,
    missing,
    complete: missing.length === 0,
    blocksLinks,
  };
}

function epicCheck(
  kind: 'ASSIGNED' | 'SCHEDULED' | 'ESTIMATED',
  scope: Child[],
  verb: string,
): CheckResult & { epicsTotal: number; epicsOk: number } {
  const reviewed = scope.flatMap((child) => child.epics?.reviewed ?? []);
  const passing = reviewed.filter((epic) => epic.gaps[kind].length === 0).length;
  const withoutEpics = scope.filter((child) => child.epics?.noEpics).length;
  const reasons: string[] = [];
  if (!scope.length) reasons.push('No work in the next 3 months');
  if (passing < reviewed.length) reasons.push(`${passing} of ${reviewed.length} in-window epics ${verb}`);
  if (withoutEpics) reasons.push(`${withoutEpics} of ${scope.length} in-window Increments/Milestones have no epics`);
  const ok = reasons.length === 0;
  return {
    ok,
    why: `${ok ? `All ${reviewed.length} in-window epics ${verb}` : reasons.join('; ')}.`,
    epicsTotal: reviewed.length,
    epicsOk: passing,
  };
}

// ——— the whole report ———

export function score(issues: Issue[], config: CheckpointConfig, runDate: string, kpiAvailable = false): Scored {
  const byKey = new Map(issues.map((issue) => [issue.key, issue]));
  const ofType = (issue: Issue, types: string[]) => types.includes(typeOf(issue));
  const tracked = config.trackedWorkstreams.length
    ? config.trackedWorkstreams
    : issues.filter((issue) => ofType(issue, config.types.workstream)).map((issue) => issue.key);

  const keys: Scored['keys'] = { missing: [], wrongType: [], done: [], canceled: [], unmappedArea: [] };
  const childrenOf = new Map<string, Issue[]>();
  for (const issue of issues) {
    const parentKey = parentOf(issue)?.key;
    if (parentKey) childrenOf.set(parentKey, [...(childrenOf.get(parentKey) ?? []), issue]);
  }

  const workstreams: Workstream[] = [];
  for (const key of tracked) {
    const issue = byKey.get(key);
    if (!issue) {
      keys.missing.push(key);
      continue;
    }
    if (!ofType(issue, config.types.workstream)) {
      keys.wrongType.push(key);
      continue;
    }
    const status = statusOf(issue);
    if (inList(status, config.statuses.done)) {
      keys.done.push(key);
      continue;
    }
    if (inList(status, config.statuses.canceled)) {
      keys.canceled.push(key);
      continue;
    }

    const ws = scoreWorkstreamFields(issue, config);
    const labels: string[] = Array.isArray(issue.fields[config.fields.labels])
      ? issue.fields[config.fields.labels]
      : [];
    const exempt = labels.includes(config.exemptLabel);
    const children = (childrenOf.get(key) ?? [])
      .filter((child) => ofType(child, config.types.increment) || ofType(child, config.types.milestone))
      .map((child) =>
        scoreChild(
          child,
          ofType(child, config.types.increment) ? 'increment' : 'milestone',
          config,
          runDate,
          kpiAvailable,
        ),
      )
      .sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999') || a.key.localeCompare(b.key));
    const graded = children.filter((child) => child.graded);

    for (const child of graded) {
      const epics = (childrenOf.get(child.key) ?? [])
        .filter((epic) => ofType(epic, config.types.epic))
        .map((epic) => scoreEpic(epic, config));
      const reviewed = epics.filter((epic) => epic.reviewed);
      child.epics = {
        reviewed,
        notReady: epics.filter((epic) => epic.notReady),
        done: epics.filter((epic) => !epic.reviewed && !epic.notReady).length,
        complete: reviewed.filter((epic) => epic.complete).length,
        noEpics: reviewed.length === 0,
      };
    }

    const area = config.areas.find((candidate) => candidate.workstreams.includes(key));
    if (!area) keys.unmappedArea.push(key);
    const depEpics = graded.flatMap((child) => [...(child.epics?.reviewed ?? []), ...(child.epics?.notReady ?? [])]);
    const linkIds = new Set(depEpics.flatMap((epic) => epic.blocksLinks.map((link) => link.id)));
    const epicsLinked = depEpics.filter((epic) => epic.blocksLinks.length).length;

    workstreams.push({
      key,
      summary: String(issue.fields.Summary ?? ''),
      status,
      area: area?.area ?? 'Unassigned Area',
      areaExec: area?.executive ?? '',
      leads: ws.leads,
      start: ws.start,
      end: ws.end,
      exempt,
      checks: ws.checks,
      wMustFailed: ws.wMustFailed,
      children,
      check1: check1(status, ws.wMustFailed, config),
      check2: ws.missing.length
        ? { ok: false, why: `Missing: ${ws.missing.join(', ')}` }
        : { ok: true, why: 'All required Workstream fields present' },
      check3: check3(graded, exempt, runDate, config.windowEnd),
      check4: check4(children, graded, exempt, runDate),
      check5: epicCheck('ASSIGNED', graded, 'assigned'),
      check6: epicCheck('SCHEDULED', graded, 'scheduled'),
      check7: { ...epicCheck('ESTIMATED', graded, 'estimated'), informational: true },
      dep: {
        ok: linkIds.size > 0,
        why: linkIds.size
          ? `Epic dependency mapping exists (${linkIds.size} Blocks link${linkIds.size === 1 ? '' : 's'} across ${epicsLinked} of ${depEpics.length} in-window epics).`
          : 'No epic dependency mapping detected (no Blocks links on in-window epics).',
        links: linkIds.size,
        epicsLinked,
        epicsTotal: depEpics.length,
      },
    });
  }

  const areaOrder = [...config.areas.map((area) => area.area), 'Unassigned Area'];
  const areas = areaOrder
    .map((name) => {
      const configured = config.areas.find((area) => area.area === name);
      const members = workstreams.filter((ws) => ws.area === name);
      if (configured)
        members.sort((a, b) => configured.workstreams.indexOf(a.key) - configured.workstreams.indexOf(b.key));
      return { area: name, executive: configured?.executive ?? '', workstreams: members };
    })
    .filter((area) => area.workstreams.length);

  return { runDate, windowEnd: config.windowEnd, workstreams, areas, keys, kpiAvailable };
}
