import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { WATCHDOG_NOISE_VIEW_TABS } from '@/constants/watchdog-campaign.constants';
import { WatchdogNoiseView } from '@/enums/watchdog-noise-view.enum';
import type { WatchdogCampaignViewSwitchProps } from '@/types/watchdog-campaign.types';

/** Switches the alert list between real alerts and the grouped scans the edge refused. */
export function WatchdogCampaignViewSwitch({
  view,
  t,
}: WatchdogCampaignViewSwitchProps): ReactElement {
  return (
    <div className="flex flex-col gap-1">
      <div
        role="group"
        aria-label={t('adminWatchdog.address.views.label')}
        className="flex flex-wrap gap-2"
      >
        {WATCHDOG_NOISE_VIEW_TABS.map((tab) => (
          <Button
            key={tab.view}
            type="button"
            size="sm"
            variant={view.noise === tab.view ? 'default' : 'outline'}
            aria-pressed={view.noise === tab.view}
            onClick={() => view.setNoise(tab.view)}
            className="touch:min-h-11"
          >
            {t(tab.labelKey)}
          </Button>
        ))}
      </div>
      {view.noise === WatchdogNoiseView.ONLY ? (
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.address.views.refusedNote')}
        </p>
      ) : null}
    </div>
  );
}
