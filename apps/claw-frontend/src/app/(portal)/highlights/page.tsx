'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';

import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { FeatureUnavailable } from '@/components/feature-access/feature-unavailable';
import { HighlightAccessNotice } from '@/components/highlights/highlight-access-notice';
import { HighlightJobList } from '@/components/highlights/highlight-job-list';
import { HighlightPlanLimits } from '@/components/highlights/highlight-plan-limits';
import { HighlightPreviousJobsPanel } from '@/components/highlights/highlight-previous-jobs-panel';
import { TiktokConnectionCard } from '@/components/highlights/tiktok-connection-card';
import { YoutubeConnectionCard } from '@/components/highlights/youtube-connection-card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ROUTES } from '@/constants/routes.constants';
import { FeaturePageView } from '@/enums/feature-access-status.enum';
import { HighlightsPageTab } from '@/enums/highlights-page-tab.enum';
import { useHighlightsPage } from '@/hooks/highlights/use-highlights-page';

/**
 * Highlight Studio: the user's jobs, the optional YouTube and TikTok connections and the way to
 * start one.
 * Without access to new work (ADR-242) the jobs stay, to open, download and delete.
 */
export default function HighlightsPage(): React.ReactElement {
  const page = useHighlightsPage();
  const { t, access, view } = page;
  if (view === FeaturePageView.LOADING) {
    return <LoadingSpinner label={t('common.loading')} />;
  }
  if (view === FeaturePageView.UNAVAILABLE) {
    return <FeatureUnavailable access={access} t={t} />;
  }
  return (
    <div className="flex flex-col gap-6 p-4 md:p-6">
      <PageHeader
        title={t('highlights.list.title')}
        description={t('highlights.list.description')}
        actions={
          page.canCreate ? (
            <Button asChild className="touch:min-h-11">
              <Link href={ROUTES.HIGHLIGHT_NEW}>
                <Plus className="me-2 h-4 w-4" aria-hidden="true" />
                {t('highlights.list.newJob')}
              </Link>
            </Button>
          ) : null
        }
      />
      <HighlightAccessNotice
        access={access}
        config={page.config.config}
        hasContent={page.history.jobs.length > 0}
        t={t}
      />
      {page.config.config?.featureAvailable === true ? (
        <HighlightPlanLimits limits={page.config.config.limits} />
      ) : null}
      <Link
        href={page.aboutHref}
        className="text-primary touch:min-h-11 inline-flex w-fit items-center text-sm underline-offset-4 hover:underline"
      >
        {t('highlights.list.howItWorks')}
      </Link>
      <Tabs
        value={page.tab}
        onValueChange={(value) =>
          page.setTab(
            value === HighlightsPageTab.Previous
              ? HighlightsPageTab.Previous
              : HighlightsPageTab.Active,
          )
        }
      >
        <TabsList>
          <TabsTrigger value={HighlightsPageTab.Active}>
            {t('highlights.list.tabActive')}
          </TabsTrigger>
          <TabsTrigger value={HighlightsPageTab.Previous}>
            {t('highlights.list.tabPrevious')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value={HighlightsPageTab.Active} className="mt-4">
          <HighlightJobList page={page} />
        </TabsContent>
        <TabsContent value={HighlightsPageTab.Previous} className="mt-4">
          <HighlightPreviousJobsPanel page={page} />
        </TabsContent>
      </Tabs>
      <Suspense fallback={null}>
        <YoutubeConnectionCard />
        <TiktokConnectionCard />
      </Suspense>
    </div>
  );
}
