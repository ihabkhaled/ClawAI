import { WatchdogNoiseView } from '@/enums/watchdog-noise-view.enum';

/** The URL parameter of the alerts page that opens the "Refused at edge" view. */
export const WATCHDOG_NOISE_PARAM = 'noise';
/** The alerts table's page number in the URL; switching views starts at page one. */
export const WATCHDOG_ALERTS_PAGE_PARAM = 'al_page';
/** The service sends at most this many paths and sources per campaign. */
export const WATCHDOG_CAMPAIGN_LIST_MAX = 20;

export const WATCHDOG_NOISE_VIEW_TABS: ReadonlyArray<{
  view: WatchdogNoiseView;
  labelKey: string;
}> = [
  { view: WatchdogNoiseView.EXCLUDE, labelKey: 'adminWatchdog.address.views.alerts' },
  { view: WatchdogNoiseView.ONLY, labelKey: 'adminWatchdog.address.views.refusedAtEdge' },
];
