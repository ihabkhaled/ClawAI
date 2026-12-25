import { describe, expect, it } from 'vitest';

import { QuotaWindowKind } from '@/enums';
import { resolveExhaustedQuotaNotice } from '@/utilities/chat-limit-notice.utility';

const quota = {
  dailyLimit: 100,
  used: 100,
  remaining: 0,
  unlimited: false,
  adminBypass: false,
  windows: [{ window: QuotaWindowKind.Day, limit: 100, used: 100 }],
};

describe('the standing limit notice with bought credit', () => {
  it('shows none while bought credit pays past the token window', () => {
    expect(resolveExhaustedQuotaNotice({ ...quota, boughtCreditContinues: true })).toBeNull();
  });

  it('shows it as before without that', () => {
    expect(resolveExhaustedQuotaNotice(quota)).not.toBeNull();
  });
});
