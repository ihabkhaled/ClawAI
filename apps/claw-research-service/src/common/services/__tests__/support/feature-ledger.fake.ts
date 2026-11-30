import { randomUUID } from 'node:crypto';

import type { FeatureReservation, FeatureSettlementOutcome } from '@claw/shared-entitlements';

export type LedgerRow = {
  id: string;
  feature: string;
  requestId: string;
  state: 'RESERVED' | 'CONSUMED' | 'RELEASED';
};

export type FeatureLedgerFake = {
  adapter: {
    recordFeatureUsage: (input: { feature: string; requestId: string }) => Promise<void>;
    reserveFeatureUsage: (input: {
      feature: string;
      requestId: string;
    }) => Promise<FeatureReservation>;
    settleFeatureUsage: (id: string, outcome: FeatureSettlementOutcome) => Promise<void>;
  };
  rows: LedgerRow[];
  /** Runs the plan has spent or is holding. */
  used: (feature: string) => number;
  held: () => number;
};

/**
 * auth-service's feature ledger, as research-service sees it through the shared
 * adapter, for a plan with a LIMITED rule. `recordFeatureUsage` is the real
 * consume route: it answers success whether or not it counted anything.
 */
export function createFeatureLedgerFake(limits: Record<string, number>): FeatureLedgerFake {
  const rows: LedgerRow[] = [];
  const caps = new Map(Object.entries(limits));
  const capOf = (feature: string): number => caps.get(feature) ?? Number.POSITIVE_INFINITY;
  const active = (feature: string): number =>
    rows.filter((row) => row.feature === feature && row.state !== 'RELEASED').length;
  const hold = (feature: string, requestId: string): LedgerRow | null => {
    if (active(feature) >= capOf(feature)) return null;
    const row: LedgerRow = { id: randomUUID(), feature, requestId, state: 'RESERVED' };
    rows.push(row);
    return row;
  };

  const adapter = {
    recordFeatureUsage: async (input: { feature: string; requestId: string }): Promise<void> => {
      const row = hold(input.feature, input.requestId);
      if (row !== null) row.state = 'CONSUMED';
    },
    reserveFeatureUsage: async (input: {
      feature: string;
      requestId: string;
    }): Promise<FeatureReservation> => {
      const row = hold(input.feature, input.requestId);
      return row === null
        ? {
            allowed: false,
            reason: 'FEATURE_TRIAL_EXHAUSTED',
            used: active(input.feature),
            limit: capOf(input.feature),
            window: 'MONTH',
          }
        : { allowed: true, reservationId: row.id };
    },
    settleFeatureUsage: async (id: string, outcome: FeatureSettlementOutcome): Promise<void> => {
      const row = rows.find((candidate) => candidate.id === id);
      if (row?.state === 'RESERVED') row.state = outcome === 'CONSUME' ? 'CONSUMED' : 'RELEASED';
    },
  };

  return {
    adapter,
    rows,
    used: active,
    held: (): number => rows.filter((row) => row.state === 'RESERVED').length,
  };
}
