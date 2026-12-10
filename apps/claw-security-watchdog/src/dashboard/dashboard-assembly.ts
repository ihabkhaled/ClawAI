import { redactText } from '../explorer/export-redact';
import type { InsightsWindow } from '../explorer/explorer.types';
import { INSIGHTS_WINDOWS, insightsWindowStart } from '../explorer/insights';
import { isAttackOutcome, type AttackOutcome } from '../outcome/attack-outcome.constants';
import { SIGNATURE_FAMILIES } from '../watchers/log/signatures/signature-families.constants';
import {
  ATTENTION_OUTCOMES,
  EXPLANATION_MAX_LENGTH,
  FAMILY_NAME_LIMIT,
  FAMILY_NAME_MAX_LENGTH,
  NEEDS_ATTENTION_LIMIT,
  OTHER_FAMILY,
  TOP_ATTACKER_LIMIT,
} from './dashboard.constants';
import type {
  AckRow,
  AttackerRow,
  AttackFunnel,
  AttentionItem,
  AttentionRow,
  DashboardRaw,
  DashboardResult,
  FamilyRow,
  FamilyTimeline,
  HourRow,
  OutcomeRow,
  TopAttacker,
} from './dashboard.types';

const HOURS_PER_DAY = 24;
const MINUTE_MS = 60_000;

/** A value we do not recognise is `unknown`, which is never read as safe. */
function countOutcomes(rows: readonly OutcomeRow[]): Map<AttackOutcome, number> {
  const counts = new Map<AttackOutcome, number>();
  for (const row of rows) {
    const outcome = isAttackOutcome(row.outcome) ? row.outcome : 'unknown';
    counts.set(outcome, (counts.get(outcome) ?? 0) + row.count);
  }
  return counts;
}

export function assembleFunnel(rows: readonly OutcomeRow[]): AttackFunnel {
  const counts = countOutcomes(rows);
  const attackRequests = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const refusedAtEdge = counts.get('refused-at-edge') ?? 0;
  return {
    attackRequests,
    refusedAtEdge,
    reachedApp: attackRequests - refusedAtEdge - (counts.get('rate-limited') ?? 0),
    served: counts.get('served') ?? 0,
  };
}

export function assembleTopAttackers(
  rows: readonly AttackerRow[],
  bannedSources: readonly string[],
): TopAttacker[] {
  const banned = new Set(bannedSources);
  return rows.slice(0, TOP_ATTACKER_LIMIT).map((row) => ({
    source: redactText(row.source),
    requests: row.requests,
    outcomes: Object.fromEntries(countOutcomes(row.outcomes)),
    banned: banned.has(row.source),
    lastSeenAt: row.lastSeenAt,
  }));
}

const CATEGORY_NAMES: ReadonlyMap<string, string> = new Map(
  SIGNATURE_FAMILIES.map(({ category, name }) => [category, name]),
);

/** A signature category id is shown by its readable name; anything else is already what to show. */
function familyName(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  const name = CATEGORY_NAMES.get(text) ?? text;
  return name === '' ? 'unknown' : redactText(name).slice(0, FAMILY_NAME_MAX_LENGTH);
}

/** The biggest families by name, everything else under "other"; every bucket lists every name. */
export function assembleFamilies(
  window: InsightsWindow,
  now: Date,
  rows: readonly FamilyRow[],
): FamilyTimeline {
  const named = rows.map((row) => ({ ...row, name: familyName(row.family) }));
  const totals = new Map<string, number>();
  for (const row of named) totals.set(row.name, (totals.get(row.name) ?? 0) + row.count);
  const top = [...totals]
    .filter(([name]) => name !== OTHER_FAMILY)
    .sort(([nameA, a], [nameB, b]) => b - a || nameA.localeCompare(nameB))
    .slice(0, FAMILY_NAME_LIMIT)
    .map(([name]) => name);
  const kept = new Set(top);
  const names = totals.size > kept.size ? [...top, OTHER_FAMILY] : top;

  // eslint-disable-next-line security/detect-object-injection -- `window` is a validated enum
  const { windowMs, bucketMs } = INSIGHTS_WINDOWS[window];
  const start = insightsWindowStart(window, now).getTime();
  const buckets = Array.from(
    { length: windowMs / bucketMs },
    () => new Map<string, number>(names.map((name) => [name, 0])),
  );
  for (const row of named) {
    const bucket = buckets.at(row.index);
    if (row.index < 0 || bucket === undefined) continue;
    const name = kept.has(row.name) ? row.name : OTHER_FAMILY;
    bucket.set(name, (bucket.get(name) ?? 0) + row.count);
  }
  return {
    names,
    timeline: buckets.map((counts, index) => ({
      bucketStart: new Date(start + index * bucketMs).toISOString(),
      counts: Object.fromEntries(counts),
    })),
  };
}

export function assembleHourOfDay(rows: readonly HourRow[]): number[] {
  return Array.from({ length: HOURS_PER_DAY }, (_, hour) =>
    rows.reduce((sum, row) => (row.hour === hour ? sum + row.count : sum), 0),
  );
}

/** The worst outcome folded into the alert, so a served request is not hidden by a later refusal. */
function attentionOutcome(row: AttentionRow): string | null {
  const folded = new Map(Object.entries(row.outcomeCounts ?? {}));
  const worst = ATTENTION_OUTCOMES.find(
    (outcome) => row.outcome === outcome || (folded.get(outcome) ?? 0) > 0,
  );
  return worst ?? row.outcome ?? null;
}

export function assembleNeedsAttention(rows: readonly AttentionRow[]): AttentionItem[] {
  return rows.slice(0, NEEDS_ATTENTION_LIMIT).map((row) => ({
    id: String(row._id),
    kind: redactText(row.kind ?? 'unknown'),
    source: typeof row.source === 'string' ? redactText(row.source) : null,
    outcome: attentionOutcome(row),
    // Redact before cutting, so the cut cannot leave half a secret that no longer matches.
    explanation: redactText(row.explanation ?? '').slice(0, EXPLANATION_MAX_LENGTH),
    lastSeenAt: (row.lastSeenAt ?? row.createdAt)?.toISOString() ?? null,
  }));
}

export function assembleTimeToAcknowledge(
  rows: readonly AckRow[],
): DashboardResult['timeToAcknowledge'] {
  const minutes = rows
    .flatMap(({ createdAt, acknowledgedAt }) => {
      if (!createdAt || !acknowledgedAt) return [];
      const elapsed = (acknowledgedAt.getTime() - createdAt.getTime()) / MINUTE_MS;
      return Number.isFinite(elapsed) && elapsed >= 0 ? [elapsed] : [];
    })
    .sort((a, b) => a - b);
  const upper = minutes.at(Math.floor(minutes.length / 2));
  const lower = minutes.at(Math.floor((minutes.length - 1) / 2));
  const median =
    upper === undefined || lower === undefined ? null : Math.round(((upper + lower) / 2) * 10) / 10;
  return { medianMinutes: median, count: minutes.length };
}

export function assembleDashboard(
  window: InsightsWindow,
  now: Date,
  raw: DashboardRaw,
): DashboardResult {
  return {
    window,
    funnel: assembleFunnel(raw.outcomes),
    topAttackers: assembleTopAttackers(raw.attackers, raw.bannedSources),
    families: assembleFamilies(window, now, raw.families),
    hourOfDay: assembleHourOfDay(raw.hours),
    needsAttention: assembleNeedsAttention(raw.attention),
    timeToAcknowledge: assembleTimeToAcknowledge(raw.acknowledgements),
    selfTest: raw.selfTest,
  };
}
