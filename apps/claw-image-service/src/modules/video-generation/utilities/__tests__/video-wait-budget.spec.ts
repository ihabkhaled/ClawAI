import { PAYG_RESERVATION_TTL_MS } from '@claw/shared-constants';

import {
  VIDEO_DOWNLOAD_TIMEOUT_MS,
  VIDEO_STORE_TIMEOUT_MS,
} from '../../constants/video-generation.constants';
import { videoWaitBudgetMs } from '../video-wait-budget.utility';

describe('videoWaitBudgetMs', () => {
  it('keeps a short configured wait as it is', () => {
    expect(videoWaitBudgetMs(60_000, 0)).toBe(60_000);
  });

  it('cuts a long configured wait so wait, download and store end before the hold may be reclaimed', () => {
    const budget = videoWaitBudgetMs(60 * 60_000, 0);

    expect(budget + VIDEO_DOWNLOAD_TIMEOUT_MS + VIDEO_STORE_TIMEOUT_MS).toBeLessThan(
      PAYG_RESERVATION_TTL_MS,
    );
  });

  it('takes the time the hold has already been held out of the wait', () => {
    expect(videoWaitBudgetMs(60 * 60_000, 60_000)).toBe(videoWaitBudgetMs(60 * 60_000, 0) - 60_000);
  });

  it('answers zero or less when no time is left', () => {
    expect(videoWaitBudgetMs(60_000, PAYG_RESERVATION_TTL_MS)).toBeLessThanOrEqual(0);
  });
});
