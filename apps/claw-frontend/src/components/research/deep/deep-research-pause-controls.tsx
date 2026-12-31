'use client';

import type { FormEvent, ReactElement } from 'react';
import { useId } from 'react';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDeepResearchPause } from '@/hooks/research/use-deep-research-pause';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchPauseControlsProps } from '@/types/deep-research-pause.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { deepFinishConsequenceOf } from '@/utilities/deep-research-money.utility';
import { hasDeepJobActions } from '@/utilities/deep-research-pause.utility';

/**
 * Where a job waits at its limit: add money and go on, or finish now with what was found. A running job with an
 * accepted limit can be finished too. Draws nothing for any other job.
 */
export function DeepResearchPauseControls({
  job,
}: DeepResearchPauseControlsProps): ReactElement | null {
  return hasDeepJobActions(job) ? <DeepResearchPauseActions job={job} /> : null;
}

function DeepResearchPauseActions({ job }: DeepResearchPauseControlsProps): ReactElement {
  const { t, locale } = useTranslation();
  const pause = useDeepResearchPause(job);
  const inputId = useId();
  const money = (value: number): string => formatMicroUsd(value, locale);
  const range = pause.question?.topUp ?? null;
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    pause.addBudget();
  };
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 text-sm" data-testid="deep-research-actions">
      {pause.isExtending ? <p role="status">{t('deepResearchJobs.pause.extending')}</p> : null}
      {pause.question !== null && range === null ? (
        <p data-testid="deep-research-no-top-up">{t('deepResearchJobs.pause.noTopUp')}</p>
      ) : null}
      {range === null ? null : (
        <form className="flex flex-col gap-2" onSubmit={submit} data-testid="deep-research-top-up">
          <label htmlFor={inputId} className="font-medium">
            {t('deepResearchJobs.pause.amountLabel')}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id={inputId}
              type="text"
              inputMode="decimal"
              dir="ltr"
              className="w-32"
              value={pause.amount}
              onChange={(event) => pause.setAmount(event.target.value)}
              aria-describedby={`${inputId}-range`}
            />
            <Button
              type="submit"
              size="sm"
              disabled={pause.addMicroUsd === null}
              isLoading={pause.isAdding}
            >
              {pause.addMicroUsd === null
                ? t('deepResearchJobs.pause.add')
                : t('deepResearchJobs.pause.addAmount', { amount: money(pause.addMicroUsd) })}
            </Button>
          </div>
          <p id={`${inputId}-range`} className="text-muted-foreground text-xs">
            {t('deepResearchJobs.pause.range', {
              min: money(range.minMicroUsd),
              max: money(range.maxMicroUsd),
            })}
          </p>
        </form>
      )}
      {pause.canFinish ? (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => pause.setFinishOpen(true)}
        >
          {t('deepResearchJobs.pause.finish')}
        </Button>
      ) : null}
      <ConfirmDialog
        open={pause.finishOpen}
        onOpenChange={pause.setFinishOpen}
        title={t('deepResearchJobs.pause.finishTitle')}
        description={`${t('deepResearchJobs.pause.finishBody')} ${deepFinishConsequenceOf(job.money, t, locale)}`.trim()}
        confirmLabel={t('deepResearchJobs.pause.finish')}
        cancelLabel={t('deepResearchJobs.pause.keep')}
        onConfirm={pause.finish}
        isConfirming={pause.isFinishing}
        destructive={false}
      />
    </div>
  );
}
