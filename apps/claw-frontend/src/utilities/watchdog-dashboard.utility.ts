import {
  WATCHDOG_DASHBOARD_HOURS,
  WATCHDOG_FUNNEL_ORDER,
  WATCHDOG_HEAT_CLASSES,
} from '@/constants/watchdog-dashboard.constants';
import { WatchdogSelfTestStatus } from '@/enums/watchdog-self-test-status.enum';
import type {
  WatchdogDashboardData,
  WatchdogDashboardFamilyRow,
  WatchdogDashboardFunnelData,
  WatchdogDashboardFunnelStep,
  WatchdogDashboardHourCell,
  WatchdogDashboardSelfTest,
} from '@/types/watchdog-dashboard.types';

const MALFORMED = 'watchdog-dashboard-malformed';

function toRecord(raw: unknown): Record<string, unknown> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(MALFORMED);
  }
  return raw as Record<string, unknown>;
}

function toList(raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) {
    throw new Error(MALFORMED);
  }
  return raw.map(toRecord);
}

function toNumber(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new Error(MALFORMED);
  }
  return raw;
}

function toOptionalNumber(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

function toText(raw: unknown): string | null {
  return typeof raw === 'string' && raw !== '' ? raw : null;
}

function toCounts(raw: unknown): Record<string, number> {
  return Object.fromEntries(
    Object.entries(toRecord(raw ?? {})).filter(
      (entry): entry is [string, number] => toOptionalNumber(entry[1]) !== null,
    ),
  );
}

/**
 * The dashboard answer, checked. A missing part throws, so a broken answer shows the error state
 * and never reads as "nothing happened".
 */
export function normaliseWatchdogDashboard(raw: unknown): WatchdogDashboardData {
  const record = toRecord(raw);
  const funnel = toRecord(record['funnel']);
  const families = toRecord(record['families']);
  const ackTime = toRecord(record['timeToAcknowledge']);
  const selfTest = toRecord(record['selfTest']);
  const names: unknown[] = Array.isArray(families['names']) ? families['names'] : [];
  const hours: unknown[] = Array.isArray(record['hourOfDay']) ? record['hourOfDay'] : [];
  return {
    funnel: {
      attackRequests: toNumber(funnel['attackRequests']),
      refusedAtEdge: toNumber(funnel['refusedAtEdge']),
      reachedApp: toNumber(funnel['reachedApp']),
      served: toNumber(funnel['served']),
    },
    topAttackers: toList(record['topAttackers']).map((attacker) => ({
      source: toText(attacker['source']) ?? '',
      requests: toNumber(attacker['requests']),
      outcomes: toCounts(attacker['outcomes']),
      banned: attacker['banned'] === true,
      lastSeenAt: toText(attacker['lastSeenAt']),
    })),
    families: {
      names: names.filter((name): name is string => typeof name === 'string'),
      timeline: toList(families['timeline']).map((bucket) => ({
        bucketStart: toText(bucket['bucketStart']) ?? '',
        counts: toCounts(bucket['counts']),
      })),
    },
    hourOfDay: Array.from(
      { length: WATCHDOG_DASHBOARD_HOURS },
      (_, hour) => toOptionalNumber(hours[hour]) ?? 0,
    ),
    needsAttention: toList(record['needsAttention']).map((item) => ({
      id: toText(item['id']) ?? '',
      kind: toText(item['kind']) ?? '',
      source: toText(item['source']),
      outcome: toText(item['outcome']),
      explanation: toText(item['explanation']) ?? '',
      lastSeenAt: toText(item['lastSeenAt']),
    })),
    timeToAcknowledge: {
      medianMinutes: toOptionalNumber(ackTime['medianMinutes']),
      count: toNumber(ackTime['count']),
    },
    selfTest: {
      lastOkAt: toText(selfTest['lastOkAt']),
      lastFailedAt: toText(selfTest['lastFailedAt']),
      logToAlertSeconds: toOptionalNumber(selfTest['logToAlertSeconds']),
    },
  };
}

export function buildWatchdogFunnelSteps(
  funnel: WatchdogDashboardFunnelData,
): WatchdogDashboardFunnelStep[] {
  return WATCHDOG_FUNNEL_ORDER.map((key) => ({
    key,
    count: funnel[key],
    percent:
      funnel.attackRequests > 0
        ? Math.min(100, Math.round((funnel[key] / funnel.attackRequests) * 100))
        : 0,
  }));
}

/** One row per attack family, all on the same scale, busiest family first. */
export function buildWatchdogFamilyRows(
  families: WatchdogDashboardData['families'],
): WatchdogDashboardFamilyRow[] {
  const { names, timeline } = families;
  const max = Math.max(1, ...timeline.flatMap((bucket) => Object.values(bucket.counts)));
  return names
    .map((name) => {
      const points = timeline.map((bucket) => {
        const count = bucket.counts[name] ?? 0;
        return { bucketStart: bucket.bucketStart, count, percent: (count / max) * 100 };
      });
      return { name, points, total: points.reduce((sum, point) => sum + point.count, 0) };
    })
    .sort((a, b) => b.total - a.total);
}

/** Level 0 is an empty hour; any request at all is at least level 1. */
export function buildWatchdogHourCells(hours: readonly number[]): WatchdogDashboardHourCell[] {
  const max = Math.max(1, ...hours);
  const top = WATCHDOG_HEAT_CLASSES.length - 1;
  return hours.map((count, hour) => ({
    hour: String(hour).padStart(2, '0'),
    count,
    level: count > 0 ? Math.ceil((count / max) * top) : 0,
  }));
}

/** A failure stands unless a readable, later pass replaced it. */
export function getWatchdogSelfTestStatus(
  selfTest: WatchdogDashboardSelfTest,
): WatchdogSelfTestStatus {
  const { lastOkAt, lastFailedAt } = selfTest;
  if (lastFailedAt !== null) {
    return lastOkAt !== null && Date.parse(lastOkAt) > Date.parse(lastFailedAt)
      ? WatchdogSelfTestStatus.PASSED
      : WatchdogSelfTestStatus.FAILED;
  }
  return lastOkAt === null ? WatchdogSelfTestStatus.NEVER : WatchdogSelfTestStatus.PASSED;
}
