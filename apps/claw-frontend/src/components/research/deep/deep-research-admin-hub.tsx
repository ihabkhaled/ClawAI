'use client';

import { DeepResearchAdminCardView } from '@/components/research/deep/deep-research-admin-card';
import { DeepResearchAdminLinks } from '@/components/research/deep/deep-research-admin-links';
import { DeepResearchAdminPublicSwitch } from '@/components/research/deep/deep-research-admin-public-switch';
import { DeepResearchAdminReadiness } from '@/components/research/deep/deep-research-admin-readiness';
import { useDeepResearchAdmin } from '@/hooks/research/use-deep-research-admin';
import { useDeepResearchHub } from '@/hooks/research/use-deep-research-hub';
import { useDeepResearchPublicSwitch } from '@/hooks/research/use-deep-research-public-switch';

/**
 * Research, Deep research settings: the one place for the main switch (Off, Admins only, Everyone), the job limits,
 * how ready the feature is, the switch for the plan line on pricing, and a link, with its current state, to every
 * other place that decides how Deep research behaves.
 */
export function DeepResearchAdminHub(): React.ReactElement {
  const admin = useDeepResearchAdmin();
  const hub = useDeepResearchHub(admin.view);
  const publicSwitch = useDeepResearchPublicSwitch();
  const { t, locale } = admin;
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-6">
      <DeepResearchAdminReadiness t={t} locale={locale} facts={hub.facts} />
      <DeepResearchAdminCardView controller={admin} />
      <DeepResearchAdminPublicSwitch t={t} control={publicSwitch} />
      <DeepResearchAdminLinks
        t={t}
        locale={locale}
        priceMicroUsd={hub.priceMicroUsd}
        researchSettings={hub.researchSettings}
        models={hub.facts.models}
        keys={hub.facts.keys}
      />
    </div>
  );
}
