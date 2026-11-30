'use client';

import type { ReactElement } from 'react';

import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { FeatureGateNotice } from '@/components/feature-access/feature-gate-notice';
import { FeatureUnavailable } from '@/components/feature-access/feature-unavailable';
import { LiveHistoryDetailDialog } from '@/components/live/live-history-detail-dialog';
import { LiveHistoryList } from '@/components/live/live-history-list';
import { LiveModal } from '@/components/live/live-modal';
import { LiveStartForm } from '@/components/live/live-start-form';
import { LiveSummaryDialog } from '@/components/live/live-summary-dialog';
import { LiveSupportedPlatforms } from '@/components/live/live-supported-platforms';
import { LiveUsageCard } from '@/components/live/live-usage-card';
import { FeaturePageView } from '@/enums/feature-access-status.enum';
import { useLivePage } from '@/hooks/live/use-live-page';

/**
 * Live & Videos (ADR-221): analyze a stream or video, summarize a video, see your minutes and
 * history. Without access to new work (ADR-242) only what was already watched stays, to manage.
 */
export default function LivePage(): ReactElement {
  const controller = useLivePage();
  const { t, access, view } = controller;
  if (view === FeaturePageView.LOADING) {
    return <LoadingSpinner label={t('common.loading')} />;
  }
  if (view === FeaturePageView.UNAVAILABLE) {
    return <FeatureUnavailable access={access} t={t} />;
  }
  const hasHistory = controller.history.items.length > 0;
  return (
    <div className="flex flex-col gap-6 p-4 md:p-6">
      <PageHeader title={t('live.page.title')} description={t('live.page.description')} />
      <FeatureGateNotice access={access} hasContent={hasHistory} t={t} />
      {access.canCreate ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <LiveStartForm
                form={controller.form}
                t={t}
                onStart={controller.start}
                onSummarize={controller.summary.openSummary}
              />
            </div>
            <LiveUsageCard usage={controller.usage} t={t} locale={controller.locale} />
          </div>
          <LiveSupportedPlatforms t={t} />
        </>
      ) : null}
      {access.canCreate || hasHistory || controller.history.isError ? (
        <LiveHistoryList
          history={controller.history}
          actions={controller.historyActions}
          t={t}
          locale={controller.locale}
          onOpen={controller.openDetail}
        />
      ) : null}
      {controller.sessionInput ? (
        <LiveModal input={controller.sessionInput} onClose={controller.closeModal} />
      ) : null}
      <LiveSummaryDialog
        estimate={controller.summary.estimate}
        t={t}
        onConfirm={controller.summary.confirmSummary}
        onCancel={controller.summary.closeSummary}
      />
      {controller.detailId ? (
        <LiveHistoryDetailDialog
          sessionId={controller.detailId}
          clockOrigin={controller.detailClockOrigin}
          canEnhance={access.canCreate}
          onClose={controller.closeDetail}
        />
      ) : null}
    </div>
  );
}
