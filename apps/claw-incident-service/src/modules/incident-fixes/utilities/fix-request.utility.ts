import { randomBytes } from 'node:crypto';

import type { FixRequest } from '../../../generated/prisma';
import { INCIDENT_FIX_TOKEN_BYTES } from '../../incidents/constants/incident-fix.constants';
import { IncidentSeverity } from '../../incidents/enums/incident-stored.enum';
import type { FixRequestView } from '../../incidents/types/incident-fix.types';
import { PRISMA_UNIQUE_VIOLATION } from '../constants/incident-fixes.constants';

export function newClaimToken(): string {
  return randomBytes(INCIDENT_FIX_TOKEN_BYTES).toString('hex');
}

/** A broken unique index means somebody else holds the claim; anything else is a real failure. */
export function nullOnUniqueViolation(error: unknown): null {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  if (code === PRISMA_UNIQUE_VIOLATION) return null;
  throw error;
}

/** The named severity and every higher one. An unknown name gives nothing, never everything. */
export function severitiesFrom(lowest: string): IncidentSeverity[] {
  const order = [
    IncidentSeverity.LOW,
    IncidentSeverity.MEDIUM,
    IncidentSeverity.HIGH,
    IncidentSeverity.CRITICAL,
  ];
  const from = order.findIndex((severity) => severity === lowest);
  return from < 0 ? [] : order.slice(from);
}

/** Never the claim token hash. */
export function toFixRequestView(row: FixRequest): FixRequestView {
  return {
    id: row.id,
    incidentId: row.incidentId,
    state: row.state,
    attempts: row.attempts,
    runnerId: row.runnerId,
    summary: row.summary,
    summaryFlagged: row.summaryFlagged,
    changedFiles: row.changedFiles,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
