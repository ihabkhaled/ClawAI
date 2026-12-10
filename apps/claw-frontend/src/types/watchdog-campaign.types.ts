import type { WatchdogNoiseView } from '@/enums/watchdog-noise-view.enum';

import type { TranslateFunction } from './i18n.types';
import type { WatchdogAlert } from './security-watchdog.types';

/** Many requests of one attack run, grouped into one alert. Paths were typed by the attacker. */
export type WatchdogCampaign = {
  family: string;
  requests: number;
  paths: string[];
  sources: string[];
  sourceCount: number;
  startedAt: string;
  lastAt: string;
  noise: boolean;
};

/** A known probe set the requests belong to. */
export type WatchdogProbeFamily = { id: string; name: string; cves: string[] };

export type WatchdogCampaignSpan = { key: string; count: number };

export type WatchdogCampaignProps = { alert: WatchdogAlert; t: TranslateFunction };

export type WatchdogNoiseViewController = {
  noise: WatchdogNoiseView;
  setNoise: (noise: WatchdogNoiseView) => void;
};

export type WatchdogCampaignViewSwitchProps = {
  view: WatchdogNoiseViewController;
  t: TranslateFunction;
};
