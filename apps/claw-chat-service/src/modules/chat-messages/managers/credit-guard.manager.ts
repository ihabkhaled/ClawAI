import { type Logger } from '@nestjs/common';

import { CREDIT_GUARD_ROUTING_MODE } from '../constants/credit-guard.constants';
import { type AccessControlService } from '../services/access-control.service';
import type {
  CreditFallbackNotice,
  CreditGuardFacts,
  CreditGuardVerdict,
} from '../types/credit-fallback.types';
import type { CandidateChainState } from '../types/execution-outcome.types';
import type { MessageRoutedData } from '../types/execution.types';
import {
  creditGuardRefusal,
  creditGuardSkipRecord,
  creditGuardVerdict,
  creditSpentLastNotice,
  isCreditSpendingProvider,
  wouldSpendPurchasedCredit,
} from '../utilities/credit-guard.utility';

/**
 * The AUTO credit guard (ADR-161 amendment 2026-12-12). In AUTO the user did not pick the model,
 * so a paid pick must not spend their PURCHASED credit while an included model can answer.
 * Order: plan allowance first, purchased credit last, never silently. The user's setting decides
 * what happens to a paid pick that would reach the credit:
 * - ASK and FALLBACK set it aside for the last pass; the included model that answers carries a
 *   notice (ASK words it with a link to the setting, FALLBACK keeps the small notice);
 * - STOP ends the turn with the credit refusal (402), nothing is swapped or spent.
 * Facts are read lazily (only for a paid candidate in an AUTO turn) and any failure to read them
 * means no guard: it can only narrow a turn, never break one.
 */
export class CreditGuardManager {
  constructor(
    private readonly logger: Logger,
    private readonly accessControlService: AccessControlService,
  ) {}

  /** What to do with this candidate. SKIP and REFUSE are already recorded on `chain`. */
  async verdictFor(
    candidate: { provider: string; model: string },
    index: number,
    candidates: ReadonlyArray<{ provider: string; model: string }>,
    payload: MessageRoutedData,
    chain: CandidateChainState,
    userId: string | undefined,
  ): Promise<CreditGuardVerdict> {
    if (
      payload.routingMode !== CREDIT_GUARD_ROUTING_MODE ||
      !isCreditSpendingProvider(candidate.provider)
    ) {
      return 'RUN';
    }
    const facts = await this.factsFor(chain, userId);
    if (facts === null) {
      return 'RUN';
    }
    const verdict = creditGuardVerdict({
      facts,
      candidates,
      index,
      released: chain.creditGuardReleased,
    });
    if (verdict === 'SKIP') {
      chain.creditGuardDeferred.push(index);
      chain.creditGuardSkipRecord ??= creditGuardSkipRecord(candidate, facts.mode);
      this.logger.debug(
        `credit guard: setting aside ${candidate.provider}/${candidate.model} (would spend purchased credit, mode=${facts.mode}); an included model is still to come`,
      );
    } else if (verdict === 'REFUSE') {
      chain.creditRefusal ??= creditGuardRefusal();
      chain.lastError = chain.creditRefusal;
      chain.creditStopped = true;
      this.logger.debug(
        `credit guard: STOP, ${candidate.provider}/${candidate.model} would spend purchased credit; ending the turn with the credit refusal`,
      );
    }
    return verdict;
  }

  /**
   * The notice for a paid AUTO answer that reached purchased credit because nothing included
   * could answer first (or all of them failed). Undefined for every other answer.
   */
  spentLastNotice(
    candidate: { provider: string; model: string },
    payload: MessageRoutedData,
    chain: CandidateChainState,
  ): CreditFallbackNotice | undefined {
    const facts = chain.creditGuardFacts;
    return payload.routingMode === CREDIT_GUARD_ROUTING_MODE &&
      facts !== undefined &&
      facts !== null &&
      isCreditSpendingProvider(candidate.provider) &&
      wouldSpendPurchasedCredit(facts.wallet)
      ? creditSpentLastNotice(candidate, facts.mode)
      : undefined;
  }

  private async factsFor(
    chain: CandidateChainState,
    userId: string | undefined,
  ): Promise<CreditGuardFacts | null> {
    if (chain.creditGuardFacts !== undefined) {
      return chain.creditGuardFacts;
    }
    chain.creditGuardFacts = null;
    if (userId === undefined || userId.length === 0) {
      return null;
    }
    try {
      chain.creditGuardFacts = await this.accessControlService.creditGuardFactsFor(userId);
    } catch (error: unknown) {
      this.logger.warn(
        `credit guard: facts unreadable for user=${userId}, no guard this turn — ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return chain.creditGuardFacts;
  }
}
