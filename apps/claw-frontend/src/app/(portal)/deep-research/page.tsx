'use client';

import Link from 'next/link';

import { PortalDeepResearchPriceRules } from '@/components/billing/portal-deep-research-price-rules';
import { PortalPricingStageNotice } from '@/components/billing/portal-pricing-stage-notice';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { DeepResearchAdminNotice } from '@/components/research/deep/deep-research-admin-notice';
import { DeepResearchJobsTable } from '@/components/research/deep/deep-research-jobs-table';
import { DeepResearchStartCard } from '@/components/research/deep/deep-research-start-card';
import { CREDIT_TOPUP_QUERY_KEY, CREDIT_TOPUP_QUERY_VALUE } from '@/constants/credit.constants';
import { DEEP_RESEARCH_REFUSAL_KEYS } from '@/constants/deep-research.constants';
import { ROUTES } from '@/constants/routes.constants';
import { DeepResearchAvailability, DeepResearchRefusal } from '@/enums/deep-research.enum';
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
      <DeepResearchAdminNotice t={t} availability={eligibility?.availability} />
      <PortalPricingStageNotice />
      <PortalDeepResearchPriceRules />
      {eligibility === null ||
      eligibility.reason === null ||
      eligibility.availability === DeepResearchAvailability.OFF ? null : (
        <p role="status" className="rounded border p-3 text-sm" data-testid="deep-unavailable">
          {t(DEEP_RESEARCH_REFUSAL_KEYS[eligibility.reason])}
          {eligibility.reason === DeepResearchRefusal.NO_CREDIT_OR_LIMIT ? (
            <>
              {' '}
              <Link
                href={`${ROUTES.PLAN}?${CREDIT_TOPUP_QUERY_KEY}=${CREDIT_TOPUP_QUERY_VALUE}`}
                className="text-primary font-medium underline"
                data-testid="deep-topup-link"
              >
                {t('deepResearchChat.gate.topUp')}
              </Link>
            </>
          ) : null}
          {eligibility.reason === DeepResearchRefusal.ALREADY_RUNNING &&
          ctrl.runningJobId !== null ? (
            <>
              {' '}
              <Link
                href={`${ROUTES.DEEP_RESEARCH}/${encodeURIComponent(ctrl.runningJobId)}`}
                className="text-primary font-medium underline"
                data-testid="deep-running-link"
              >
                {t('deepResearchJobs.actions.open')}
              </Link>
            </>
          ) : null}
        </p>
      )}
      {eligibility?.available === true ? (
        <DeepResearchStartCard
          t={t}
          locale={ctrl.locale}
          eligibility={eligibility}
          allowance={ctrl.allowance}
          form={ctrl.form}
        />
      ) : null}
      <DeepResearchJobsTable
        t={t}
        locale={ctrl.locale}
        list={ctrl.list}
        actions={ctrl.rowActions}
      />
    </div>
  );
}
