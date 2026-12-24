'use client';

import { ProductFeature } from '@claw/shared-types';
import type { ReactElement } from 'react';

import { AdminPlanFeatureAccess } from '@/components/admin/feature-access/admin-plan-feature-access';
import { AdminRoleFeatureAccess } from '@/components/admin/feature-access/admin-role-feature-access';
import { AdminHighlightJobs } from '@/components/admin/highlights/admin-highlight-jobs';
import { AdminHighlightOverview } from '@/components/admin/highlights/admin-highlight-overview';
import { AdminHighlightPolicy } from '@/components/admin/highlights/admin-highlight-policy';
import { AdminHighlightSourceFetch } from '@/components/admin/highlights/admin-highlight-source-fetch';
import { AdminHighlightTiktok } from '@/components/admin/highlights/admin-highlight-tiktok';
import { AdminHighlightUsageLookup } from '@/components/admin/highlights/admin-highlight-usage-lookup';
import { AdminHighlightYoutube } from '@/components/admin/highlights/admin-highlight-youtube';
import { PageHeader } from '@/components/common/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AdminHighlightsTab } from '@/enums/admin-highlights-tab.enum';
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
      <Tabs
        value={controller.tab}
        onValueChange={(value) =>
          controller.setTab(
            value === AdminHighlightsTab.Jobs
              ? AdminHighlightsTab.Jobs
              : AdminHighlightsTab.Overview,
          )
        }
      >
        <TabsList>
          <TabsTrigger value={AdminHighlightsTab.Overview}>
            {t('highlights.admin.tabOverview')}
          </TabsTrigger>
          <TabsTrigger value={AdminHighlightsTab.Jobs}>{t('highlights.admin.tabJobs')}</TabsTrigger>
        </TabsList>
        {/* Kept mounted: the plan access picks and the usage lookup hold unsaved input, and a tab switch must not drop it. */}
        <TabsContent
          value={AdminHighlightsTab.Overview}
          forceMount
          className="mt-4 flex flex-col gap-8 data-[state=inactive]:hidden"
        >
          <AdminPlanFeatureAccess
            feature={ProductFeature.HIGHLIGHTS}
            meteredSlugs={controller.policy.planSlugs}
            onAddMeters={controller.policy.config === null ? null : controller.policy.addPlan}
          />
          <AdminRoleFeatureAccess feature={ProductFeature.HIGHLIGHTS} />
          <AdminHighlightUsageLookup />
          <AdminHighlightOverview controller={controller} />
          <AdminHighlightPolicy policy={controller.policy} t={t} />
          <AdminHighlightYoutube youtube={controller.youtube} t={t} />
          <AdminHighlightTiktok tiktok={controller.tiktok} t={t} locale={controller.locale} />
          <AdminHighlightSourceFetch sourceFetch={controller.sourceFetch} t={t} />
        </TabsContent>
        <TabsContent value={AdminHighlightsTab.Jobs} className="mt-4">
          <AdminHighlightJobs controller={controller} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
