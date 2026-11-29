'use client';

import type { ReactElement } from 'react';

import { AdminHighlightJobs } from '@/components/admin/highlights/admin-highlight-jobs';
import { AdminHighlightOverview } from '@/components/admin/highlights/admin-highlight-overview';
import { AdminHighlightPolicy } from '@/components/admin/highlights/admin-highlight-policy';
import { AdminHighlightYoutube } from '@/components/admin/highlights/admin-highlight-youtube';
import { PageHeader } from '@/components/common/page-header';
import { useAdminHighlights } from '@/hooks/admin/highlights/use-admin-highlights';

/** Highlight Studio admin (ADMIN_HIGHLIGHTS_MANAGE, gated by ROUTE_PERMISSIONS). */
export default function AdminHighlightsPage(): ReactElement {
  const controller = useAdminHighlights();
  const { t } = controller;
  return (
    <div className="flex flex-col gap-8 p-4 md:p-6">
      <PageHeader
        title={t('highlights.admin.title')}
        description={t('highlights.admin.description')}
      />
      <AdminHighlightOverview controller={controller} />
      <AdminHighlightPolicy policy={controller.policy} t={t} />
      <AdminHighlightYoutube youtube={controller.youtube} t={t} />
      <AdminHighlightJobs controller={controller} />
    </div>
  );
}
