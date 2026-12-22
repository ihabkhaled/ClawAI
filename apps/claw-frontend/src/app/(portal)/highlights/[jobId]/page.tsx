'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

import { LoadingSpinner } from '@/components/common/loading-spinner';
import { HighlightClipGrid } from '@/components/highlights/highlight-clip-grid';
import { HighlightProgress } from '@/components/highlights/highlight-progress';
import { HighlightPublishDialog } from '@/components/highlights/highlight-publish-dialog';
import { HighlightResultsPanel } from '@/components/highlights/highlight-results-panel';
import { HighlightTiktokDialog } from '@/components/highlights/highlight-tiktok-dialog';
import { HighlightTiktokPosts } from '@/components/highlights/highlight-tiktok-posts';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { useHighlightJobPage } from '@/hooks/highlights/use-highlight-job-page';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** One job: live progress, then its clips. Safe to leave and come back. */
export default function HighlightJobPage(): React.ReactElement {
  const page = useHighlightJobPage();
  const { t, data, config } = page;
  const { job } = data;
  const title = job?.title ?? t('highlights.list.untitled');
  return (
    <div className="flex flex-col gap-6 p-4 md:p-6">
      <Link
        href={ROUTES.HIGHLIGHTS}
        className="touch:py-2 flex items-center gap-1 self-start text-sm underline"
      >
        <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        {t('highlights.job.back')}
      </Link>
      {data.isLoading ? <LoadingSpinner label={t('highlights.job.loading')} /> : null}
      {data.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p className="text-destructive text-sm">
            {t(data.isNotFound ? 'highlights.errors.notFound' : 'highlights.job.error')}
          </p>
          {data.isNotFound ? null : (
            <Button variant="outline" size="sm" onClick={data.refresh}>
              {t('common.retry')}
            </Button>
          )}
        </div>
      ) : null}
      {job === null ? null : (
        <>
          <h1
            dir={resolveTextDirection(title)}
            className="text-start text-2xl font-bold break-words"
          >
            {title}
          </h1>
          <HighlightResultsPanel
            job={job}
            clips={data.clips}
            t={t}
            locale={page.locale}
            onDeadline={data.refresh}
          />
          <HighlightProgress page={page} job={job} />
          {/* After the deadline there is nothing to show: the panel above explains why. */}
          {job.resultsExpired ? null : <HighlightClipGrid page={page} job={job} />}
          {/* A waiting post keeps its own file, so it stays visible after the results are gone. */}
          <HighlightTiktokPosts jobId={job.id} clips={data.clips} />
          {page.tiktok.target === null || job.resultsExpired ? null : (
            <HighlightTiktokDialog
              job={job}
              clips={data.clips}
              target={page.tiktok.target}
              rightsVersion={config.config?.rightsVersion ?? ''}
              onClose={page.tiktok.close}
            />
          )}
          {page.publishTarget === null || job.resultsExpired ? null : (
            <HighlightPublishDialog
              job={job}
              clips={data.clips}
              target={page.publishTarget}
              rightsVersion={config.config?.rightsVersion ?? ''}
              onClose={page.closePublish}
            />
          )}
        </>
      )}
    </div>
  );
}
