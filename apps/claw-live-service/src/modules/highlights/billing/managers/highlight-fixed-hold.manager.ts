import { Inject, Injectable, Logger } from '@nestjs/common';
import { isPaygCreditExhaustedError, type PaygHold, PaygMeter } from '@claw/shared-entitlements';
import { BillingErrorCode, PaygSurface } from '@claw/shared-types';

import { HighlightChargeKind } from '../../../../generated/prisma';
import type { HighlightFixedCharge } from '../../contracts/types/highlight-charge.types';
import {
  HIGHLIGHT_FINALIZE_RETRY_DELAYS_MS,
  HIGHLIGHT_PAYG_ANALYSIS_WORKFLOW,
  HIGHLIGHT_PAYG_MODEL,
  HIGHLIGHT_PAYG_OUTPUT_TOKENS,
  HIGHLIGHT_PAYG_PROVIDER,
  HIGHLIGHT_PAYG_RENDER_WORKFLOW,
} from '../constants/highlight-billing.constants';
import { HIGHLIGHT_PAYG_METER } from '../constants/highlight-billing-tokens.constants';
import { HighlightFixedHoldKind } from '../enums/highlight-fixed-hold-kind.enum';
import { HighlightMeterUnavailableError } from '../errors/highlight-meter-unavailable.error';
import type { HighlightFixedHold } from '../types/highlight-billing.types';

/**
 * The auth hold of one fixed-price unit (surface HIGHLIGHT_STUDIO). The requestId is the charge key
 * with no attempt number, so a retried reserve reuses an open hold. A settled hold is not reused by
 * auth, which is why the caller checks the ledger first. Never logs a balance (rule 37 item 4).
 */
@Injectable()
export class HighlightFixedHoldManager {
  private readonly logger = new Logger(HighlightFixedHoldManager.name);

  constructor(@Inject(HIGHLIGHT_PAYG_METER) private readonly payg: PaygMeter) {}

  async take(charge: HighlightFixedCharge): Promise<HighlightFixedHold> {
    let hold: PaygHold;
    try {
      hold = await this.payg.reserve({
        userId: charge.userId,
        requestId: charge.idempotencyKey,
        provider: HIGHLIGHT_PAYG_PROVIDER,
        model: HIGHLIGHT_PAYG_MODEL,
        surface: PaygSurface.HIGHLIGHT_STUDIO,
        workflow:
          charge.kind === HighlightChargeKind.RENDER
            ? HIGHLIGHT_PAYG_RENDER_WORKFLOW
            : HIGHLIGHT_PAYG_ANALYSIS_WORKFLOW,
        promptTokens: 0,
        cachedPromptTokens: 0,
        requestedMaxOutputTokens: HIGHLIGHT_PAYG_OUTPUT_TOKENS,
        fixedCostMicroUsd: Number(charge.amountMicroUsd),
      });
    } catch (error: unknown) {
      return this.refusal(charge, error);
    }
    if (hold.clamped) {
      await this.payg.release(hold, 'CANCELLED');
      return { kind: HighlightFixedHoldKind.REFUSED };
    }
    return { kind: HighlightFixedHoldKind.HELD, hold, heldAtMs: Date.now() };
  }

  async release(hold: PaygHold): Promise<void> {
    await this.payg.release(hold, 'CANCELLED');
  }

  /**
   * Settles the hold of a unit just charged. A hold auth does not confirm is logged as an error: it
   * may have been reclaimed, so nothing was collected. Never take a new hold for it here: that is
   * how one unit would be charged twice. Never throws.
   */
  async settle(hold: PaygHold, amountMicroUsd: bigint): Promise<void> {
    if (!hold.metered) return;
    const outcome = await this.finalizeUntilAnswered(hold, amountMicroUsd);
    if (outcome?.settled !== true) {
      this.logger.error(
        `finalize not confirmed reservationId=${String(hold.reservationId)} answered=${String(outcome !== undefined)}`,
      );
    }
  }

  /**
   * On a replay of a unit already in the ledger: collects the hold if a crash left it open. "Already
   * settled" is the usual answer and moves no money.
   */
  async settleReplayed(hold: PaygHold, amountMicroUsd: bigint): Promise<void> {
    const outcome = await this.finalizeUntilAnswered(hold, amountMicroUsd);
    if (outcome?.settled === true) {
      this.logger.warn(
        `settled a hold a crash left open reservationId=${String(hold.reservationId)}`,
      );
    }
  }

  /** A repeat moves no money (auth settles a hold once), so an unanswered finalize is sent again. */
  private async finalizeUntilAnswered(
    hold: PaygHold,
    amountMicroUsd: bigint,
  ): ReturnType<PaygMeter['finalize']> {
    let outcome = await this.finalize(hold, amountMicroUsd);
    for (const delayMs of HIGHLIGHT_FINALIZE_RETRY_DELAYS_MS) {
      if (outcome !== undefined) break;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      outcome = await this.finalize(hold, amountMicroUsd);
    }
    return outcome;
  }

  private finalize(hold: PaygHold, amountMicroUsd: bigint): ReturnType<PaygMeter['finalize']> {
    return this.payg.finalize(
      hold,
      { promptTokens: 0, completionTokens: 0, cachedPromptTokens: 0, reasoningTokens: 0 },
      { fixedCostMicroUsd: Number(amountMicroUsd) },
    );
  }

  private refusal(charge: HighlightFixedCharge, error: unknown): HighlightFixedHold {
    if (!isPaygCreditExhaustedError(error)) throw error;
    this.logger.warn(`hold refused requestId=${charge.idempotencyKey} code=${error.errorCode}`);
    if (
      error.errorCode === BillingErrorCode.PAYG_PRICING_UNAVAILABLE ||
      error.errorCode === BillingErrorCode.PAYG_MODEL_UNPRICED
    ) {
      throw new HighlightMeterUnavailableError();
    }
    return { kind: HighlightFixedHoldKind.REFUSED };
  }
}
