import type { FeatureSettlementOutcome } from '@claw/shared-entitlements';

import type { ResearchUsageService } from '../services/research-usage.service';
import type { ResearchCallPrice, ReservedResearchFeature } from '../types/research-usage.types';

/**
 * The units ONE provider or platform call holds: one per network request, all
 * settled together, once, when it is known whether the call delivered. A request
 * that arrives after settlement (an adapter still running past its time limit)
 * gives its unit straight back and is not sent.
 */
export class ResearchUsageLease {
  private readonly held: Array<string | null> = [];
  private requested = 0;
  private closed = false;

  constructor(
    private readonly usage: Pick<ResearchUsageService, 'reserve' | 'settle'>,
    private readonly userId: string,
    private readonly feature: ReservedResearchFeature,
    private readonly requestIdPrefix: string,
    /** Told how many units were consumed (the research cost ledger, plan B8). */
    private readonly onConsumed?: (units: number) => void,
    /** The vendor row a search goes to, for the money held on each request. */
    private readonly provider?: ResearchCallPrice,
  ) {}

  /** Call right before a network request. Answers its request id; throws the plan refusal. */
  async take(): Promise<string> {
    this.requested += 1;
    const requestId = `${this.requestIdPrefix}:${String(this.requested)}`;
    const reservationId = await this.usage.reserve(
      this.userId,
      this.feature,
      requestId,
      this.provider,
    );
    if (this.closed) {
      await this.usage.settle(reservationId, 'RELEASE');
      throw new Error('research.usage.call_already_settled');
    }
    this.held.push(reservationId);
    return requestId;
  }

  async settle(outcome: FeatureSettlementOutcome): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    await Promise.all(
      this.held.map(async (reservationId) => this.usage.settle(reservationId, outcome)),
    );
    if (outcome === 'CONSUME') {
      this.onConsumed?.(this.held.length);
    }
  }
}
