import { PAYG_DEFAULT_PROVIDERS } from '@claw/shared-constants';
import { BillingErrorCode } from '@claw/shared-types';
import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { recordGet } from '../../../common/utilities/record-lookup.utility';
import { PAYG_CREDIT_ERROR_MESSAGES } from '../constants/payg.constants';
import { CreditFallbackReason } from '../enums/credit-fallback-reason.enum';
import type {
  CreditFallbackNotice,
  CreditGuardFacts,
  CreditGuardInput,
  CreditGuardMode,
  CreditGuardVerdict,
} from '../types/credit-fallback.types';
import { isPaygExemptProvider, normalizePaygProvider } from './payg-metering.utility';

/**
 * True for a provider whose calls draw the user's credit. A PREFERENCE only: auth-service stays
 * the one authority on what is charged (ADR-082), this decides which candidate is tried first.
 * A provider this list has not heard of is not guarded, so the guard can only ever add a
 * protection for a provider that is known to cost money.
 */
export function isCreditSpendingProvider(provider: string): boolean {
  const normalized = normalizePaygProvider(provider).toUpperCase();
  return (
    !isPaygExemptProvider(provider) &&
    PAYG_DEFAULT_PROVIDERS.some((metered) => metered.toUpperCase() === normalized)
  );
}

/**
 * True when a metered call from this wallet would reach the PURCHASED credit: some is held, and
 * the plan allowance cannot cover a turn. Plan allowance first, credit last (owner, 2026-12-12).
 *
 * The turn ceiling is auth's `paygWallet.turnCeilingMicroUsd` (ADR-296); chat keeps no copy of the
 * number. No figures (null), or a ceiling that is absent, not a number, not a safe integer or not
 * above zero, means no guard: never clamped, never guessed.
 */
export function wouldSpendPurchasedCredit(wallet: CreditGuardFacts['wallet']): boolean {
  return (
    wallet !== null &&
    isUsableTurnCeiling(wallet.turnCeilingMicroUsd) &&
    wallet.purchasedMicroUsd > 0 &&
    wallet.grantAvailableMicroUsd < wallet.turnCeilingMicroUsd
  );
}

/** A ceiling the guard trusts: a safe integer above zero. Anything else is "no ceiling", never repaired. */
function isUsableTurnCeiling(ceiling: unknown): ceiling is number {
  return typeof ceiling === 'number' && Number.isSafeInteger(ceiling) && ceiling > 0;
}

/** The mode a user's setting resolves to: absent or unknown is today's FALLBACK. */
export function toCreditGuardMode(mode: string | undefined): CreditGuardMode {
  return mode === 'ASK' || mode === 'STOP' ? mode : 'FALLBACK';
}

/** True when an included (no-credit) candidate is still to come after `index`. */
export function hasIncludedCandidateAfter(
  candidates: ReadonlyArray<{ provider: string }>,
  index: number,
): boolean {
  return candidates.slice(index + 1).some((candidate) => isPaygExemptProvider(candidate.provider));
}

/**
 * What the guard says about the candidate at `index` (an AUTO turn, the caller has checked):
 * - RUN: not a credit-spending provider, or the allowance covers the turn, or the credit is last.
 * - SKIP: it would spend purchased credit and an included model can still answer (ASK, FALLBACK);
 *   the candidate is kept for the last pass.
 * - REFUSE: STOP, the turn ends with the credit refusal (402) and nothing else is dialled.
 * With no included candidate left the paid one runs (credit last) and the answer says so.
 */
export function creditGuardVerdict(input: CreditGuardInput): CreditGuardVerdict {
  const candidate = input.candidates.at(input.index);
  if (
    input.released ||
    candidate === undefined ||
    !isCreditSpendingProvider(candidate.provider) ||
    !wouldSpendPurchasedCredit(input.facts.wallet)
  ) {
    return 'RUN';
  }
  if (input.facts.mode === 'STOP') {
    return 'REFUSE';
  }
  return hasIncludedCandidateAfter(input.candidates, input.index) ? 'SKIP' : 'RUN';
}

/** The 402 a STOP turn ends with: the same upgrade notice an empty wallet raises. */
export function creditGuardRefusal(): BusinessException {
  return new BusinessException(
    recordGet(PAYG_CREDIT_ERROR_MESSAGES, BillingErrorCode.PAYG_CREDIT_EXHAUSTED) ?? '',
    BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
    HttpStatus.PAYMENT_REQUIRED,
  );
}

/** The notice for the first paid model the guard skipped, worded by the user's setting. */
export function creditGuardSkipRecord(
  candidate: { provider: string; model: string },
  mode: CreditGuardMode,
): CreditFallbackNotice {
  return {
    originalProvider: candidate.provider,
    originalModel: candidate.model,
    reason: CreditFallbackReason.WOULD_SPEND_CREDIT,
    mode: mode === 'ASK' ? 'ASK' : 'FALLBACK',
  };
}

/** The notice for a paid answer that used purchased credit because nothing included could answer. */
export function creditSpentLastNotice(
  answered: { provider: string; model: string },
  mode: CreditGuardMode,
): CreditFallbackNotice {
  return {
    originalProvider: answered.provider,
    originalModel: answered.model,
    reason: CreditFallbackReason.CREDIT_USED_NO_INCLUDED_MODEL,
    mode: mode === 'ASK' ? 'ASK' : 'FALLBACK',
  };
}
