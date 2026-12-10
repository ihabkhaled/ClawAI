/**
 * Renders the detector catalog to `docs/04-backend/watchdog-detector-catalog.md`. Regenerate with
 * `UPDATE_CATALOG_DOC=1 npx vitest run src/catalog` from this workspace.
 */
import { classifyEventSeverity } from '../explorer/classify-severity';
import {
  DISK_HIGH_PERCENT,
  DISK_KINDS,
  DISK_MEDIUM_PERCENT,
  FAIL2BAN_BAN_KIND,
  FAIL2BAN_MEDIUM_FAILURES,
  FAIL2BAN_RECIDIVE_FRAGMENT,
  HOST_KIND_PREFIX,
  TAMPER_SOURCE,
} from '../explorer/severity.constants';
import { VERDICT_KINDS, type Verdict } from '../explorer/verdict.constants';
import { DETECTOR_CATALOG } from './detector-catalog';
import type { DetectorCatalogEntry } from './detector-catalog.types';

const VERDICT_HEADINGS: Readonly<Record<Verdict, { title: string; intro: string }>> = {
  incident: {
    title: 'Incidents',
    intro: 'Signs of a break-in, or of a hostile action that worked.',
  },
  attack: { title: 'Attacks', intro: 'Hostile activity with no sign that it worked.' },
  posture: { title: 'Weak settings', intro: 'A weakness in how something is set up.' },
  operational: {
    title: 'Operational problems',
    intro: 'The system or its monitoring is unwell. No attacker is implied.',
  },
  activity: { title: 'Activity', intro: 'Recorded for information.' },
};

/** Events the watchdog raises about itself carry the tamper source, which is always critical. */
const SELF_PROTECTION_KINDS: readonly string[] = ['log-chain-broken', 'watchers-silenced'];

function severityFor(kind: string, severity: string): string {
  return classifyEventSeverity({ source: '', severity, rawEvidence: { kind } });
}

/** How the dashboard grades this kind, for each severity a watcher can store. */
function describeSeverity(kind: string): string {
  if (SELF_PROTECTION_KINDS.includes(kind)) {
    return `always critical (it comes from ${TAMPER_SOURCE}).`;
  }
  const confirmed = `stored as confirmed-threat: ${severityFor(kind, 'confirmed-threat')}`;
  if (DISK_KINDS.includes(kind)) {
    return `${confirmed}; otherwise high from ${DISK_HIGH_PERCENT} percent full, medium from ${DISK_MEDIUM_PERCENT} percent, else low.`;
  }
  if (kind === FAIL2BAN_BAN_KIND) {
    return `${confirmed}; otherwise medium for a ${FAIL2BAN_RECIDIVE_FRAGMENT} rule or ${FAIL2BAN_MEDIUM_FAILURES} or more failures, else low.`;
  }
  const others = `stored as suspicious: ${severityFor(kind, 'suspicious')}; stored as info: ${severityFor(kind, 'info')}`;
  const base = `${confirmed}; ${others}.`;
  if (!kind.startsWith(HOST_KIND_PREFIX)) return base;
  return `${base} A host event that is not a confirmed threat takes the level the host watcher gave it.`;
}

function renderEntry(kind: string, entry: DetectorCatalogEntry): string[] {
  return [
    `### \`${kind}\``,
    '',
    `**${entry.title}**`,
    '',
    `- Watcher: ${entry.watcher}`,
    `- Dashboard severity: ${describeSeverity(kind)}`,
    `- What it means: ${entry.meaning}`,
    `- Common false alarms: ${entry.falsePositives}`,
    `- What to check: ${entry.check}`,
    `- When to act: ${entry.escalate}`,
    '',
  ];
}

export function renderDetectorCatalogMarkdown(): string {
  const lines: string[] = [
    '# Watchdog detector catalog',
    '',
    'This document explains every kind of alert the security watchdog can show, in plain words. It is for the operator who receives an alert and has to decide what to do.',
    '',
    'It is generated from `apps/claw-security-watchdog/src/catalog/detector-catalog.ts`, so do not edit it by hand. To regenerate it, run `UPDATE_CATALOG_DOC=1 npx vitest run src/catalog` in `apps/claw-security-watchdog`.',
    '',
    'The numbers below are the default thresholds. Most can be changed by configuration.',
    '',
  ];
  for (const { verdict, kinds } of VERDICT_KINDS) {
    // eslint-disable-next-line security/detect-object-injection -- `verdict` is a closed union.
    const heading = VERDICT_HEADINGS[verdict];
    lines.push(`## ${heading.title}`, '', heading.intro, '');
    for (const kind of kinds) {
      // eslint-disable-next-line security/detect-object-injection -- `kind` is a constant.
      const entry = DETECTOR_CATALOG[kind];
      if (entry !== undefined) lines.push(...renderEntry(kind, entry));
    }
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
