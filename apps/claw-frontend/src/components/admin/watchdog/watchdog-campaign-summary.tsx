import type { ReactElement } from 'react';

import type { WatchdogCampaignProps } from '@/types/watchdog-campaign.types';
import { getWatchdogCampaignSpan } from '@/utilities/watchdog-campaign.utility';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

/** One compact line for a grouped attack run or a known probe set; nothing for any other alert. */
export function WatchdogCampaignSummary({ alert, t }: WatchdogCampaignProps): ReactElement | null {
  const { campaign, probeFamily } = alert;
  if (campaign === undefined && probeFamily === undefined) {
    return null;
  }
  const span = campaign ? getWatchdogCampaignSpan(campaign.startedAt, campaign.lastAt) : null;
  const family =
    probeFamily?.name ?? (campaign?.family ? getWatchdogKindTitle(t, campaign.family) : '');
  const cves = probeFamily?.cves ?? [];
  return (
    <ul
      aria-label={t('adminWatchdog.address.campaign.label')}
      className="text-muted-foreground flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-xs"
      data-testid="watchdog-campaign-summary"
    >
      {campaign === undefined ? null : (
        <>
          <li>{t('adminWatchdog.address.campaign.requests', { count: campaign.requests })}</li>
          {span === null ? null : <li>{t(span.key, { count: span.count })}</li>}
          <li>{t('adminWatchdog.address.campaign.paths', { count: campaign.paths.length })}</li>
          <li>{t('adminWatchdog.address.campaign.sources', { count: campaign.sourceCount })}</li>
        </>
      )}
      {family === '' ? null : (
        <li className="text-foreground min-w-0 font-medium break-all">
          {t('adminWatchdog.address.campaign.family', { name: family })}
        </li>
      )}
      {cves.length === 0 ? null : (
        <li dir="ltr" className="min-w-0 break-all">
          {cves.join(', ')}
        </li>
      )}
    </ul>
  );
}
