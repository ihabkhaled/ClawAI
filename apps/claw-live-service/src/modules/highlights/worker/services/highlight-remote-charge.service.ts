import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightSplitOpenKind } from '../../contracts/enums/highlight-split-open-kind.enum';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { ChargePort } from '../../contracts/ports/highlight-charge.port';
import type {
  HighlightChargeOutcome,
  HighlightFixedCharge,
  HighlightSpendReservation,
} from '../../contracts/types/highlight-charge.types';
import type { HighlightJobLease } from '../../contracts/types/highlight-job.types';
import {
  HIGHLIGHT_GATEWAY_CHARGE_TIMEOUT_MS,
  HIGHLIGHT_GATEWAY_PATHS,
} from '../../gateway/constants/highlight-gateway.constants';
import {
  highlightGatewayAckSchema,
  highlightGatewayCommitReplySchema,
  highlightGatewayOpenReplySchema,
} from '../../gateway/schemas/highlight-gateway-reply.schema';
import { HighlightGatewayClient } from '../clients/highlight-gateway.client';
import { HighlightGatewayUnavailableError } from '../errors/highlight-gateway-unavailable.error';
import { HighlightWorkerLeaseService } from './highlight-worker-lease.service';

/**
 * ChargePort in the highlight worker: open at the API, do the work here, commit there. The worker
 * names the charge key and what is due; the API decides the price. Open, commit and abort are safe to
 * repeat, so a lost answer is asked again. A commit that never answers is NOT aborted: it may have
 * happened, and the retried unit then replays it from the ledger.
 */
@Injectable()
export class HighlightRemoteChargeService implements ChargePort {
  private readonly logger = new Logger(HighlightRemoteChargeService.name);

  constructor(
    private readonly gateway: HighlightGatewayClient,
    private readonly leases: HighlightWorkerLeaseService,
  ) {}

  async withFixedCharge<TResult>(
    charge: HighlightFixedCharge,
    work: () => Promise<TResult>,
    dueFor?: (value: TResult) => bigint,
  ): Promise<HighlightChargeOutcome<TResult>> {
    charge.signal.throwIfAborted();
    const lease = this.leases.required(charge.jobId);
    const step = { lease, kind: charge.kind, idempotencyKey: charge.idempotencyKey };
    const opened = await this.billing(() =>
      this.gateway.repeatable(
        HIGHLIGHT_GATEWAY_PATHS.chargeOpen,
        step,
        highlightGatewayOpenReplySchema,
        { timeoutMs: HIGHLIGHT_GATEWAY_CHARGE_TIMEOUT_MS },
      ),
    );
    if (opened.kind === HighlightSplitOpenKind.PAUSED) {
      return { kind: HighlightChargeOutcomeKind.PAUSED, reason: opened.reason };
    }
    if (opened.kind === HighlightSplitOpenKind.CHARGED) {
      const value = await work();
      return { kind: HighlightChargeOutcomeKind.COMPLETED, value, chargedMicroUsd: 0n };
    }
    let value: TResult;
    let due: bigint;
    try {
      value = await work();
      charge.signal.throwIfAborted();
      due = this.dueOf(charge, dueFor?.(value));
    } catch (error: unknown) {
      await this.abort(lease, charge.idempotencyKey);
      throw error;
    }
    return this.commit({ ...step, dueMicroUsd: due.toString() }, value);
  }

  /** The approved maximum is counted by the API alone; the worker never reserves spend itself. */
  reserveSpend(): Promise<HighlightSpendReservation> {
    return Promise.reject(this.notHere());
  }

  reserveModelSpend(): Promise<HighlightSpendReservation> {
    return Promise.reject(this.notHere());
  }

  settleSpend(): Promise<bigint> {
    return Promise.reject(this.notHere());
  }

  private async commit<TResult>(
    body: { lease: HighlightJobLease; idempotencyKey: string; dueMicroUsd: string },
    value: TResult,
  ): Promise<HighlightChargeOutcome<TResult>> {
    try {
      const reply = await this.billing(() =>
        this.gateway.repeatable(
          HIGHLIGHT_GATEWAY_PATHS.chargeCommit,
          body,
          highlightGatewayCommitReplySchema,
          { timeoutMs: HIGHLIGHT_GATEWAY_CHARGE_TIMEOUT_MS },
        ),
      );
      return reply.kind === HighlightChargeOutcomeKind.PAUSED
        ? { kind: HighlightChargeOutcomeKind.PAUSED, reason: reply.reason }
        : {
            kind: HighlightChargeOutcomeKind.COMPLETED,
            value,
            chargedMicroUsd: BigInt(reply.chargedMicroUsd),
          };
    } catch (error: unknown) {
      // Refused for sure (the job is stopping or moved on): give the hold back now.
      if (error instanceof HighlightLeaseLostError) {
        await this.abort(body.lease, body.idempotencyKey);
      }
      throw error;
    }
  }

  /** Best effort and never over the real error: the API's recovery releases what is left open. */
  private async abort(lease: HighlightJobLease, idempotencyKey: string): Promise<void> {
    try {
      await this.gateway.repeatable(
        HIGHLIGHT_GATEWAY_PATHS.chargeAbort,
        { lease, idempotencyKey },
        highlightGatewayAckSchema,
        { timeoutMs: HIGHLIGHT_GATEWAY_CHARGE_TIMEOUT_MS },
      );
    } catch {
      this.logger.warn(`the hold is left for the API's recovery jobId=${lease.jobId}`);
    }
  }

  /** No usable answer from billing is the same temporary failure as a meter that cannot answer. */
  private async billing<TReply>(step: () => Promise<TReply>): Promise<TReply> {
    try {
      return await step();
    } catch (error: unknown) {
      if (error instanceof HighlightGatewayUnavailableError) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE);
      }
      throw error;
    }
  }

  private dueOf(charge: HighlightFixedCharge, due: bigint | undefined): bigint {
    if (due === undefined || due > charge.amountMicroUsd) return charge.amountMicroUsd;
    return due < 0n ? 0n : due;
  }

  private notHere(): HighlightError {
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
  }
}
