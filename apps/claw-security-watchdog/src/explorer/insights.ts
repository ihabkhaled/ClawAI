/* eslint-disable security/detect-object-injection -- keys are constants or validated integers, never raw user input */
import { SEVERITY_CLASSES } from './severity.constants';
import type {
  FacetCount,
  InsightsAnomaly,
  InsightsBucket,
  InsightsResult,
  InsightsWindow,
  SeverityCounts,
} from './explorer.types';
import { buildSeverityClassExpression } from './severity-expression';
import type { MongoStage } from './events-query';

const HOUR_MS = 3_600_000;

/** Window length and bucket size: 24 h in 1 h buckets, 7 d in 6 h, 30 d in 1 d. */
export const INSIGHTS_WINDOWS: Readonly<
  Record<InsightsWindow, { windowMs: number; bucketMs: number }>
> = {
  '24h': { windowMs: 24 * HOUR_MS, bucketMs: HOUR_MS },
  '7d': { windowMs: 7 * 24 * HOUR_MS, bucketMs: 6 * HOUR_MS },
  '30d': { windowMs: 30 * 24 * HOUR_MS, bucketMs: 24 * HOUR_MS },
};

/** Anomaly threshold: a bucket is anomalous when count > mean + 3 sigma (population standard deviation). */
export const ANOMALY_SIGMA = 3;
export const TOP_LIST_SIZE = 10;

export function emptyCounts(): SeverityCounts {
  return { low: 0, medium: 0, high: 0, critical: 0 };
}

export interface InsightsRaw {
  /** One row per (bucket index, severity class) that has events. */
  buckets: { index: number; severity: string; count: number }[];
  topSources: FacetCount[];
  topKinds: FacetCount[];
  topDomains: FacetCount[];
}

/** Window start: aligned down to a bucket boundary so buckets are stable between calls. */
export function insightsWindowStart(window: InsightsWindow, now: Date): Date {
  const { windowMs, bucketMs } = INSIGHTS_WINDOWS[window];
  const end = Math.ceil(now.getTime() / bucketMs) * bucketMs;
  return new Date(end - windowMs);
}

/** Plain z-score anomalies over every bucket of the window (empty buckets count as zero). */
export function findAnomalies(timeline: readonly InsightsBucket[]): InsightsAnomaly[] {
  if (timeline.length < 2) return [];
  const mean = timeline.reduce((sum, bucket) => sum + bucket.count, 0) / timeline.length;
  const variance =
    timeline.reduce((sum, bucket) => sum + (bucket.count - mean) ** 2, 0) / timeline.length;
  const sigma = Math.sqrt(variance);
  if (sigma === 0) return [];
  return timeline
    .filter((bucket) => bucket.count > mean + ANOMALY_SIGMA * sigma)
    .map((bucket) => ({
      bucketStart: bucket.bucketStart,
      count: bucket.count,
      expected: Math.round(mean * 100) / 100,
      score: Math.round(((bucket.count - mean) / sigma) * 100) / 100,
    }));
}

export function assembleInsights(
  window: InsightsWindow,
  now: Date,
  raw: InsightsRaw,
): InsightsResult {
  const { windowMs, bucketMs } = INSIGHTS_WINDOWS[window];
  const start = insightsWindowStart(window, now).getTime();
  const bucketCount = windowMs / bucketMs;
  const timeline: InsightsBucket[] = Array.from({ length: bucketCount }, (_, index) => ({
    bucketStart: new Date(start + index * bucketMs).toISOString(),
    count: 0,
    bySeverity: emptyCounts(),
  }));
  const totals = emptyCounts();
  for (const row of raw.buckets) {
    const bucket = timeline[row.index];
    const severity = SEVERITY_CLASSES.find((name) => name === row.severity);
    if (bucket === undefined || severity === undefined) continue;
    bucket.count += row.count;
    bucket.bySeverity[severity] += row.count;
    totals[severity] += row.count;
  }
  return {
    window,
    totals: {
      events: SEVERITY_CLASSES.reduce((sum, name) => sum + totals[name], 0),
      bySeverity: totals,
    },
    timeline,
    topSources: raw.topSources.slice(0, TOP_LIST_SIZE),
    topKinds: raw.topKinds.slice(0, TOP_LIST_SIZE),
    topDomains: raw.topDomains.slice(0, TOP_LIST_SIZE),
    anomalies: findAnomalies(timeline),
  };
}

function top(field: string): MongoStage[] {
  return [
    { $group: { _id: field, count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: TOP_LIST_SIZE },
    { $project: { _id: 0, value: '$_id', count: 1 } },
  ];
}

/** One bounded aggregation for the whole window: bucket counts per class plus three top lists. */
export function buildInsightsPipeline(window: InsightsWindow, now: Date): MongoStage[] {
  const { bucketMs } = INSIGHTS_WINDOWS[window];
  const start = insightsWindowStart(window, now);
  return [
    { $match: { detectedAt: { $gte: start.toISOString() } } },
    {
      $addFields: {
        _sev: buildSeverityClassExpression(),
        _index: {
          $floor: {
            $divide: [
              {
                $subtract: [
                  { $dateFromString: { dateString: '$detectedAt', onError: start, onNull: start } },
                  start,
                ],
              },
              bucketMs,
            ],
          },
        },
      },
    },
    {
      $facet: {
        buckets: [
          { $group: { _id: { index: '$_index', severity: '$_sev' }, count: { $sum: 1 } } },
          { $project: { _id: 0, index: '$_id.index', severity: '$_id.severity', count: 1 } },
        ],
        topSources: top('$source'),
        // Events without a kind are left out: a made-up "unknown" row filters to nothing when clicked.
        topKinds: [
          { $match: { 'rawEvidence.kind': { $type: 'string' } } },
          ...top('$rawEvidence.kind'),
        ],
        topDomains: top('$domain'),
      },
    },
  ];
}
