import { Inject, Injectable } from '@nestjs/common';

import { HIGHLIGHT_SPLIT_CHARGE_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import type { HighlightSplitChargePort } from '../../contracts/ports/highlight-split-charge.port';
import type { HighlightSplitOpen } from '../../contracts/types/highlight-split-charge.types';
import type {
  HighlightGatewayChargeAbort,
  HighlightGatewayChargeCommit,
  HighlightGatewayChargeOpen,
} from '../types/highlight-gateway.types';
import type { HighlightGatewayCommitReply } from '../types/highlight-gateway-record.types';
import { highlightLeaseRefusal } from '../utilities/highlight-gateway-refusal.utility';
import { HighlightGatewayLeaseManager } from './highlight-gateway-lease.manager';
import { HighlightGatewayPriceManager } from './highlight-gateway-price.manager';

/**
 * The fixed charge on the worker's behalf. Opening needs the running job under the named lease; the
 * price, surface, user and policy version come from the API. Repeating a step after a lost answer
 * moves no more money.
 */
@Injectable()
export class HighlightGatewayChargeManager {
  constructor(
    private readonly leases: HighlightGatewayLeaseManager,
    private readonly prices: HighlightGatewayPriceManager,
    @Inject(HIGHLIGHT_SPLIT_CHARGE_PORT) private readonly billing: HighlightSplitChargePort,
  ) {}

  async open(body: HighlightGatewayChargeOpen): Promise<HighlightSplitOpen> {
    const job = await this.leases.runningJob(body.lease);
    const charge = await this.prices.charge(job, body.kind, body.idempotencyKey);
    return this.billing.open(charge, body.lease.generation);
  }

  async commit(body: HighlightGatewayChargeCommit): Promise<HighlightGatewayCommitReply> {
    const known = await this.leases.job(body.lease.jobId);
    if (known === null) throw highlightLeaseRefusal('no such job');
    // A commit whose answer was lost is asked again, maybe after the lease moved on: the ledger
    // then answers, and nothing moves.
    const charged = await this.billing.charged(body.idempotencyKey, known.id, known.userId);
    if (charged !== null) {
      return { kind: HighlightChargeOutcomeKind.COMPLETED, chargedMicroUsd: charged.toString() };
    }
    const job = await this.leases.runningJob(body.lease);
    const charge = await this.prices.charge(job, body.kind, body.idempotencyKey);
    const outcome = await this.billing.commit(
      charge,
      body.lease.generation,
      BigInt(body.dueMicroUsd),
    );
    return outcome.kind === HighlightChargeOutcomeKind.PAUSED
      ? { kind: HighlightChargeOutcomeKind.PAUSED, reason: outcome.reason }
      : {
          kind: HighlightChargeOutcomeKind.COMPLETED,
          chargedMicroUsd: outcome.chargedMicroUsd.toString(),
        };
  }

  /**
   * Giving a hold back is always safe, so a stopping job may still do it. It touches only an open,
   * uncharged reservation of this job and lease generation.
   */
  async abort(body: HighlightGatewayChargeAbort): Promise<{ ok: true }> {
    await this.billing.abort(body.lease.jobId, body.lease.generation, body.idempotencyKey);
    return { ok: true };
  }
}
