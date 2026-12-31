'use client';

import { Telescope } from 'lucide-react';
import Link from 'next/link';

import { EmptyState } from '@/components/common/empty-state';
import { ErrorState } from '@/components/common/error-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { DeepResearchJobDetail } from '@/components/research/deep/deep-research-job-detail';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { useDeepResearchJobDetail } from '@/hooks/research/use-deep-research-job-detail';
import { useTranslation } from '@/lib/i18n';

export default function DeepResearchJobPage(): React.ReactElement {
  const { t, locale } = useTranslation();
  const detail = useDeepResearchJobDetail();
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-4 p-4 md:p-6">
      {detail.isLoading ? <LoadingSpinner label={t('common.loading')} /> : null}
      {detail.isNotFound ? (
        <EmptyState
          icon={Telescope}
          title={t('deepResearchJobs.detail.notFoundTitle')}
          description={t('deepResearchJobs.detail.notFoundDescription')}
          action={
            <Button asChild variant="outline">
              <Link href={ROUTES.DEEP_RESEARCH}>{t('deepResearchJobs.detail.back')}</Link>
            </Button>
          }
        />
      ) : null}
      {detail.isError ? <ErrorState title={t('deepResearchJobs.errors.loadJob')} /> : null}
      {detail.actionErrorKey === null ? null : (
        <p role="alert" className="text-destructive text-sm">
          {t(detail.actionErrorKey)}
        </p>
      )}
      {detail.job === null ? null : (
        <DeepResearchJobDetail
          t={t}
          locale={locale}
          job={detail.job}
          isAttaching={detail.isAttaching}
          isCancelOpen={detail.isCancelOpen}
          onUseInChat={detail.useInChat}
          onAskCancel={detail.askCancel}
          onDismissCancel={detail.dismissCancel}
        />
      )}
    </div>
  );
}
