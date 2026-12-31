'use client';

import { DeepResearchPriceLineKey } from '@claw/shared-types';
import type { ReactElement } from 'react';

import { useTranslation } from '@/lib/i18n';
import type { DeepResearchMoneyBlockProps } from '@/types/deep-research-money.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import {
  deepDecisionDeadline,
  deepMoneyLinesOf,
  deepMoneyViewOf,
} from '@/utilities/deep-research-money.utility';
import { formatShortDateTime } from '@/utilities/format.utility';

/**
 * A job's money and, when it waits at its limit, the time it needs an answer by. Draws nothing for a
 * job the server sends neither for.
 */
export function DeepResearchMoneyBlock({ job }: DeepResearchMoneyBlockProps): ReactElement | null {
  const { t, locale } = useTranslation();
  const money = deepMoneyViewOf(job.money);
  const deadline = deepDecisionDeadline(job);
  if (money === null && deadline === null) {
    return null;
  }
  const amount = (value: number): string => formatMicroUsd(value, locale);
  const final = money?.final ?? null;
  const rows: Array<[string, number]> = [];
  if (money !== null) {
    rows.push(['deepResearchJobs.money.limit', money.limitMicroUsd]);
    if (final === null) {
      rows.push(
        ['deepResearchJobs.money.used', money.usedMicroUsd],
        ['deepResearchJobs.money.held', money.heldMicroUsd],
        ['deepResearchJobs.money.left', money.leftMicroUsd],
      );
    } else {
      rows.push(
        ['deepResearchJobs.money.charged', final.chargedMicroUsd],
        ['deepResearchJobs.money.returned', final.returnedMicroUsd],
      );
    }
  }
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 text-sm" data-testid="deep-research-money">
      {deadline === null ? null : (
        <p role="alert" className="font-medium">
          {t('deepResearchJobs.pause.deadline', {
            deadline: formatShortDateTime(deadline, locale),
          })}
        </p>
      )}
      {money === null ? null : (
        <section
          aria-label={t('deepResearchJobs.money.title')}
          className="border-border rounded-lg border p-3"
        >
          <h4 className="font-semibold">{t('deepResearchJobs.money.title')}</h4>
          <dl className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1">
            {rows.map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="text-muted-foreground">{t(key)}</dt>
                <dd className="text-end tabular-nums">{amount(value)}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-2 flex flex-col gap-1 text-xs">
            {deepMoneyLinesOf(money).map((line) => (
              <li key={line.key} className="break-words">
                <span className="font-medium">{t(line.labelKey)}: </span>
                {t('deepResearchJobs.money.lineUsed', {
                  used: amount(line.usedMicroUsd),
                  price: amount(line.priceMicroUsd),
                })}
                {line.chargedInFull && final === null ? (
                  <span className="text-muted-foreground block">
                    {t(
                      line.key === DeepResearchPriceLineKey.BASE
                        ? 'deepResearchJobs.money.jobChargedInFull'
                        : 'deepResearchJobs.money.chargedInFull',
                    )}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
