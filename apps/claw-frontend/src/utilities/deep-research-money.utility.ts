import type { DeepResearchMoneyLine, DeepResearchMoneyView } from '@claw/shared-types';

import { DEEP_RESEARCH_PRICE_LINE_KEYS } from '@/constants/deep-research-money.constants';
import { DeepResearchPauseReason } from '@/enums/deep-research.enum';
import type { DeepResearchProgressState } from '@/types/deep-research.types';
import type { TranslateFunction } from '@/types/i18n.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { isPausedDeepStatus } from '@/utilities/deep-research-status.utility';

const isAmount = (value: unknown): boolean =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * The server's money view, or null when any total is unreadable: a wrong amount is worse than none.
 * The browser computes no money; every figure shown is one the server sent.
 */
export function deepMoneyViewOf(
  money: DeepResearchMoneyView | null | undefined,
): DeepResearchMoneyView | null {
  if (money === null || money === undefined) {
    return null;
  }
  const totals = [money.limitMicroUsd, money.usedMicroUsd, money.heldMicroUsd, money.leftMicroUsd];
  const final = money.final ?? null;
  const finalAmounts = final === null ? [] : [final.chargedMicroUsd, final.returnedMicroUsd];
  return [...totals, ...finalAmounts].every(isAmount) ? money : null;
}

/** The lines this build can name and price; a line a newer server added is left out. */
export function deepMoneyLinesOf(
  money: DeepResearchMoneyView,
): Array<DeepResearchMoneyLine & { labelKey: string }> {
  return (money.lines ?? []).flatMap((line) => {
    const labelKey = Object.entries(DEEP_RESEARCH_PRICE_LINE_KEYS).find(
      ([key]) => key === line.key,
    )?.[1];
    return labelKey !== undefined && isAmount(line.priceMicroUsd) && isAmount(line.usedMicroUsd)
      ? [{ ...line, labelKey }]
      : [];
  });
}

/** The time by which a job waiting at its limit needs an answer; null when nothing is asked. */
export function deepDecisionDeadline(
  job: Pick<DeepResearchProgressState, 'status' | 'pause'>,
): string | null {
  const deadline = job.pause?.deadlineAt ?? null;
  const asked =
    isPausedDeepStatus(job.status) && job.pause?.reason === DeepResearchPauseReason.BUDGET_REACHED;
  return asked && deadline !== null && !Number.isNaN(Date.parse(deadline)) ? deadline : null;
}

/** What a cancel would cost now, in the server's own amounts; empty when the server sent none. */
export function deepCancelConsequenceOf(
  money: DeepResearchMoneyView | null | undefined,
  t: TranslateFunction,
  locale: string,
): string {
  const now = deepMoneyViewOf(money)?.cancelNow ?? null;
  return now === null || ![now.chargedMicroUsd, now.returnedMicroUsd].every(isAmount)
    ? ''
    : t('deepResearchJobs.consequence.cancelNow', {
        charged: formatMicroUsd(now.chargedMicroUsd, locale),
        returned: formatMicroUsd(now.returnedMicroUsd, locale),
      });
}

/** Used so far and the most "finish now" can cost, which is the accepted limit; empty without a money view. */
export function deepFinishConsequenceOf(
  money: DeepResearchMoneyView | null | undefined,
  t: TranslateFunction,
  locale: string,
): string {
  const view = deepMoneyViewOf(money);
  return view === null
    ? ''
    : t('deepResearchJobs.consequence.finishNow', {
        used: formatMicroUsd(view.usedMicroUsd, locale),
        limit: formatMicroUsd(view.limitMicroUsd, locale),
      });
}
