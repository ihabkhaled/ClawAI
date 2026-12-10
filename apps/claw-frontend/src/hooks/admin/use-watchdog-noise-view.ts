import {
  WATCHDOG_ALERTS_PAGE_PARAM,
  WATCHDOG_NOISE_PARAM,
} from '@/constants/watchdog-campaign.constants';
import { WatchdogNoiseView } from '@/enums/watchdog-noise-view.enum';
import type { WatchdogNoiseViewController } from '@/types/watchdog-campaign.types';
import type { WatchdogUrlParams } from '@/types/watchdog-explorer.types';

/** Which alert view the URL asks for; anything but `noise=only` is the normal list. */
export function useWatchdogNoiseView(url: WatchdogUrlParams): WatchdogNoiseViewController {
  const noise =
    url.params.get(WATCHDOG_NOISE_PARAM) === WatchdogNoiseView.ONLY
      ? WatchdogNoiseView.ONLY
      : WatchdogNoiseView.EXCLUDE;
  return {
    noise,
    setNoise: (next) =>
      url.update((params) => {
        params.delete(WATCHDOG_ALERTS_PAGE_PARAM);
        if (next === WatchdogNoiseView.ONLY) {
          params.set(WATCHDOG_NOISE_PARAM, next);
        } else {
          params.delete(WATCHDOG_NOISE_PARAM);
        }
      }),
  };
}
