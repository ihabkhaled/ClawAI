import {
  getWatchdogActionsCollection,
  getWatchdogEventsCollection,
} from '../../shared/mongo-client';
import type { AutoActionAuditRecord } from '../../auto-action/watchdog-actions-repository';
import type {
  WatchdogActionSummary,
  WatchdogDashboardReaderPort,
  WatchdogHeartbeatSummary,
} from '../types/ports.types';

/** A dry run only simulates; a real row succeeded unless the call, the guard or an undo failed. */
export function toActionOutcome(
  record: Pick<AutoActionAuditRecord, 'dryRun' | 'status'>,
): WatchdogActionSummary['outcome'] {
  if (record.dryRun || record.status === 'dry-run') return 'SIMULATED';
  return record.status === 'executed' || record.status === 'undo-executed' ? 'SUCCEEDED' : 'FAILED';
}

/** Rows written by other recorders (fail2ban, host collector) carry `actionSource`; auto-action rows do not. */
export function toActionSource(record: object): WatchdogActionSummary['source'] {
  const raw = (record as { actionSource?: unknown }).actionSource;
  return raw === 'fail2ban' || raw === 'host' ? raw : 'auto-action';
}

export function toActionSummary(record: AutoActionAuditRecord): WatchdogActionSummary {
  return {
    id: record.id,
    domain: record.domain,
    actionType: record.actionType,
    description: record.justification,
    dryRun: record.dryRun,
    outcome: toActionOutcome(record),
    createdAt: new Date(record.decidedAt).toISOString(),
    source: toActionSource(record),
    target: typeof record.target === 'string' && record.target !== '' ? record.target : null,
  };
}

/** Reads `watchdog_events` and `watchdog_actions` for the admin dashboard. Read-only. */
export class WatchdogDashboardReader implements WatchdogDashboardReaderPort {
  async listHeartbeats(): Promise<WatchdogHeartbeatSummary[]> {
    const events = await getWatchdogEventsCollection<{ domain: string; detectedAt: string }>();
    const rows = await events
      .aggregate<{ _id: string; lastSeenAt: string }>([
        { $group: { _id: '$domain', lastSeenAt: { $max: '$detectedAt' } } },
      ])
      .toArray();
    return rows.map((row) => ({ domain: row._id, lastSeenAt: row.lastSeenAt }));
  }

  async listActions(limit: number): Promise<WatchdogActionSummary[]> {
    const actions = await getWatchdogActionsCollection<AutoActionAuditRecord>();
    const records = await actions.find({}).sort({ decidedAt: -1 }).limit(limit).toArray();
    return records.map(toActionSummary);
  }
}
