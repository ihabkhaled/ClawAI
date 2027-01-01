import { randomUUID } from 'node:crypto';

import type { PrismaService } from '../../prisma.service';

export const uid = (): string => randomUUID();

type EventRow = Parameters<PrismaService['orm']['public']['IncidentEvent']['create']>[0];
type IncidentRow = Parameters<PrismaService['orm']['public']['Incident']['create']>[0];

/** A valid, not yet grouped event; `over` replaces any column. */
export function eventRow(over: Partial<EventRow> = {}): EventRow {
  return {
    eventId: uid(),
    userId: uid(),
    installationId: uid(),
    keyId: 'key',
    schemaVersion: 1,
    eventType: 'TOOL_CALL',
    observedAt: new Date('2030-01-01T00:00:00Z'),
    sequence: 1,
    extensionVersion: '1.0.0',
    osFamily: 'LINUX',
    attempt: 1,
    outcome: 'FAILURE',
    retryable: false,
    consentCategory: 'diagnostics',
    contentHash: 'c',
    batchHash: 'b',
    policyVersion: 1,
    trustStatus: 'VALIDATED',
    expiresAt: new Date('2099-01-01T00:00:00Z'),
    ...over,
  };
}

export function incidentRow(over: Partial<IncidentRow> = {}): IncidentRow {
  return {
    fingerprint: uid(),
    component: 'component',
    version: '1.0.0',
    firstSeenAt: new Date('2030-01-01T00:00:00Z'),
    lastSeenAt: new Date('2030-01-01T00:00:00Z'),
    ...over,
  };
}
