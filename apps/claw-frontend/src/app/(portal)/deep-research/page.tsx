'use client';

import { Telescope } from 'lucide-react';

import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { DeepResearchJobRow } from '@/components/research/deep/deep-research-job-row';
import { DeepResearchResultCard } from '@/components/research/deep/deep-research-result-card';
import { DeepResearchStartCard } from '@/components/research/deep/deep-research-start-card';
import { DEEP_RESEARCH_REFUSAL_KEYS } from '@/constants/deep-research.constants';
import { useDeepResearchPage } from '@/hooks/research/use-deep-research-page';

export default function DeepResearchPage(): React.ReactElement {
  const ctrl = useDeepResearchPage();
  const { t, eligibility } = ctrl;

  return (
    <div className="flex max-w-full min-w-0 flex-col gap-6 p-4 md:p-6">
      <PageHeader title={t('deepResearch.title')} description={t('deepResearch.description')} />
      {ctrl.isLoading ? <LoadingSpinner label={t('common.loading')} /> : null}
      {ctrl.isError ? (
        <p role="alert" className="text-destructive text-sm" data-testid="deep-load-error">
          {t('deepResearch.errors.load')}
        </p>
      ) : null}
      {eligibility === null || eligibility.reason === null ? null : (
        <p role="status" className="rounded border p-3 text-sm" data-testid="deep-unavailable">
          {t(DEEP_RESEARCH_REFUSAL_KEYS[eligibility.reason])}
        </p>
      )}
      {eligibility?.available === true ? (
        <DeepResearchStartCard
          t={t}
          locale={ctrl.locale}
          eligibility={eligibility}
          form={ctrl.form}
        />
      ) : null}
      {ctrl.actions.errorKey === null ? null : (
        <p role="alert" className="text-destructive text-sm">
          {t(ctrl.actions.errorKey)}
        </p>
      )}
      {!ctrl.isLoading && !ctrl.isError && ctrl.jobs.length === 0 ? (
        <EmptyState
          icon={Telescope}
          title={t('deepResearch.jobs.emptyTitle')}
          description={t('deepResearch.jobs.emptyDescription')}
        />
      ) : null}
      {ctrl.jobs.length === 0 ? null : (
        <section className="flex flex-col gap-3" aria-labelledby="deep-jobs-title">
          <h2 id="deep-jobs-title" className="text-lg font-semibold">
            {t('deepResearch.jobs.title')}
          </h2>
          <ul className="flex flex-col gap-3">
            {ctrl.jobs.map((job) => (
              <DeepResearchJobRow
                key={job.id}
                t={t}
                locale={ctrl.locale}
                job={job}
                isSelected={ctrl.selected?.id === job.id}
                isCancelling={ctrl.actions.cancellingId === job.id}
                onSelect={ctrl.select}
                onCancel={ctrl.actions.cancel}
              />
            ))}
          </ul>
        </section>
      )}
      {ctrl.selected === null ? null : (
        <DeepResearchResultCard
          t={t}
          locale={ctrl.locale}
          job={ctrl.selected}
          isAttaching={ctrl.actions.isAttaching}
          onUseInChat={ctrl.actions.useInChat}
        />
      )}
    </div>
  );
}
