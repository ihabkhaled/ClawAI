import type { Document, Filter } from 'mongodb';
import { WATCHDOG_ALERTS_OWN_COLLECTION } from '../../alerting/constants/alerting.constants';
import { safeText } from '../../notify/safe-text';
import { getDatabase, getWatchdogEventsCollection } from '../../shared/mongo-client';
import type { ProbedCveRow } from '../cve-watch/correlate-probes';
import type { ExposureReport } from '../exposure/exposure.types';
import type { WatcherStatusSummary } from '../watcher-status';
import type { Counted, PostureFacts } from './posture-score';

const MAX_EXAMPLES = 5;
const COUNT_CAP = 1_000;
const OLD_ALERT_AGE_MS = 7 * 24 * 3_600_000;
const QUERY_OPTIONS = { maxTimeMS: 15_000 };

/** A kind, or a joined `a+b` kind, that means an attack worked. */
const SUCCEEDED_KIND =
  /(?:^|\+)(?:attack-served|probe-succeeded|credential-attack-succeeded|success-after-attack)(?:\+|$)/;

function counted(items: readonly string[], count: number = items.length): Counted {
  return { count, examples: items.slice(0, MAX_EXAMPLES).map((item) => safeText(item, 200)) };
}

/** The reads the score needs from this service's database. */
export interface PostureReader {
  succeededAttacks(from: Date, to: Date): Promise<Counted>;
  urgentOpenAlerts(): Promise<Counted>;
  oldOpenAlerts(olderThan: Date): Promise<Counted>;
}

async function countAlerts(filter: Filter<Document>): Promise<Counted> {
  const alerts = (await getDatabase()).collection(WATCHDOG_ALERTS_OWN_COLLECTION);
  const count = await alerts.countDocuments(filter, { limit: COUNT_CAP, ...QUERY_OPTIONS });
  const rows = await alerts
    .find(filter, { projection: { explanation: 1 }, ...QUERY_OPTIONS })
    .sort({ createdAt: -1 })
    .limit(MAX_EXAMPLES)
    .toArray();
  return counted(
    rows.map((row) => String(row['explanation'])),
    count,
  );
}

const OPEN_THREAT = { acknowledged: false, category: { $ne: 'monitoring-gap' } };

export const mongoPostureReader: PostureReader = {
  async succeededAttacks(from, to) {
    const events = await getWatchdogEventsCollection();
    const filter = {
      detectedAt: { $gte: from.toISOString(), $lt: to.toISOString() },
      severity: { $ne: 'info' },
      'rawEvidence.kind': SUCCEEDED_KIND,
    };
    const count = await events.countDocuments(filter, { limit: COUNT_CAP, ...QUERY_OPTIONS });
    const rows = await events
      .find(filter, { projection: { summary: 1 }, ...QUERY_OPTIONS })
      .sort({ detectedAt: -1 })
      .limit(MAX_EXAMPLES)
      .toArray();
    return counted(
      rows.map((row) => String(row['summary'])),
      count,
    );
  },
  urgentOpenAlerts: () => countAlerts({ ...OPEN_THREAT, severity: 'high' }),
  oldOpenAlerts: (olderThan) =>
    countAlerts({
      ...OPEN_THREAT,
      severity: 'low',
      createdAt: { $lt: olderThan },
      'campaign.noise': { $ne: true },
    }),
};

export interface PostureState {
  watchers: WatcherStatusSummary;
  exposure: ExposureReport | null;
  probedCves: readonly ProbedCveRow[];
}

export async function gatherPostureFacts(
  reader: PostureReader,
  state: PostureState,
  from: Date,
  to: Date,
  now: Date,
): Promise<PostureFacts> {
  const silent = state.watchers.problems.filter((row) => row.state === 'silenced');
  const blind = state.watchers.problems.filter(
    (row) => row.state === 'idle' && row.reason !== 'starting',
  );
  const issues = state.exposure?.issues ?? [];
  const critical = issues.filter((issue) => issue.severity === 'confirmed-threat');
  const weak = issues.filter((issue) => issue.severity !== 'confirmed-threat');
  const affected = state.probedCves.filter((row) => row.verdict === 'affected');
  return {
    'attack-succeeded': await reader.succeededAttacks(from, to),
    'urgent-alert-open': await reader.urgentOpenAlerts(),
    'old-alert-open': await reader.oldOpenAlerts(new Date(now.getTime() - OLD_ALERT_AGE_MS)),
    'watcher-silent': counted(
      silent.map((row) => `${row.name}: ${row.message}`),
      silent.length,
    ),
    'watcher-blind': counted(
      blind.map((row) => `${row.name}: ${row.message}`),
      blind.length,
    ),
    'exposure-critical': counted(
      critical.map((issue) => issue.summary),
      critical.length,
    ),
    'exposure-weakness': counted(
      weak.map((issue) => issue.summary),
      weak.length,
    ),
    'exposure-not-checked': counted([], state.exposure === null ? 1 : 0),
    'probed-weakness-affected': counted(
      affected.map((row) => `${row.cve} (${row.product ?? ''} ${row.running ?? ''})`),
      affected.length,
    ),
  };
}
