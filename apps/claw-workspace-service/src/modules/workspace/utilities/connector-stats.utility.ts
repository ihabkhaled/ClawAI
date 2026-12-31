import type { WorkspaceConnector, WorkspaceHealthEvent } from '../../../generated/prisma';
import type { WorkspaceConnectorWithStats } from '../types/workspace.types';

/** The read's health events (latest one and total) and sync run count, in the shape callers use. */
export function toConnectorWithStats(
  row: WorkspaceConnector & {
    healthEvents: { latest: WorkspaceHealthEvent[]; total: number };
    syncRuns: number;
  },
): WorkspaceConnectorWithStats {
  const { healthEvents, syncRuns, ...connector } = row;
  return {
    ...connector,
    healthEvents: healthEvents.latest,
    _count: { syncRuns, healthEvents: healthEvents.total },
  };
}
