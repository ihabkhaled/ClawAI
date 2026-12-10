import type { ReactElement } from 'react';

import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import type { WatchdogCampaignProps } from '@/types/watchdog-campaign.types';

/** The paths of a grouped attack run, as plain text. */
export function WatchdogCampaignPaths({ alert, t }: WatchdogCampaignProps): ReactElement | null {
  const paths = alert.campaign?.paths ?? [];
  if (paths.length === 0) {
    return null;
  }
  return (
    <WatchdogDetailSection title={t('adminWatchdog.address.campaign.pathsTitle')}>
      <ul className="flex min-w-0 flex-col gap-1" data-testid="watchdog-campaign-paths">
        {paths.map((path) => (
          <li key={path} dir="ltr" className="min-w-0 font-mono break-all">
            {path}
          </li>
        ))}
      </ul>
    </WatchdogDetailSection>
  );
}
