'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';

import { PageHeader } from '@/components/common/page-header';
import { HighlightGateNotice } from '@/components/highlights/highlight-gate-notice';
import { HighlightJobList } from '@/components/highlights/highlight-job-list';
import { YoutubeConnectionCard } from '@/components/highlights/youtube-connection-card';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { useHighlightsPage } from '@/hooks/highlights/use-highlights-page';

/** Highlight Studio: the user's jobs, the optional YouTube connection and the way to start one. */
export default function HighlightsPage(): React.ReactElement {
  const page = useHighlightsPage();
  const { t } = page;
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
      {page.config.config === null ? null : (
        <HighlightGateNotice config={page.config.config} t={t} />
      )}
      <HighlightJobList page={page} />
      <Suspense fallback={null}>
        <YoutubeConnectionCard />
      </Suspense>
    </div>
  );
}
