'use client';

import { ProductFeature } from '@claw/shared-types';
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactElement } from 'react';

import { FeatureCreateAction } from '@/components/feature-access/feature-create-action';
import { FeatureUpgradeDialog } from '@/components/feature-access/feature-upgrade-dialog';
import { ThreadCreateDialog } from '@/components/threads/thread-create-dialog';
import { ThreadListSkeleton } from '@/components/threads/thread-list-states';
import { ThreadListView } from '@/components/threads/thread-list-view';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { useThreadsPage } from '@/hooks/threads/use-threads-page';

export default function ThreadPublicationsPage(): ReactElement {
  const page = useThreadsPage();
  const { t } = page;

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t('chat.threads')}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline">
            <Link href={ROUTES.THREAD_MY_SUGGESTIONS}>{t('chat.threadCrMineLink')}</Link>
          </Button>
          <FeatureCreateAction
            access={page.access}
            label={t('chat.threadCreateButton')}
            onCreate={page.openCreate}
            onLockedClick={page.openUpgrade}
            dataTour="threads-create"
            t={t}
          />
        </div>
      </div>
      <Suspense fallback={<ThreadListSkeleton />}>
        <ThreadListView />
      </Suspense>
      <ThreadCreateDialog
        open={page.isCreateOpen && page.access.canCreate}
        onOpenChange={page.setCreateOpen}
      />
      <FeatureUpgradeDialog
        open={page.isUpgradeOpen}
        onOpenChange={page.setUpgradeOpen}
        feature={ProductFeature.THREAD_GENERATION}
        t={t}
      />
    </div>
  );
}
