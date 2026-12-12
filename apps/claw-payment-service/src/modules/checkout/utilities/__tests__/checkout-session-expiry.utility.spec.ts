import { SettingsError } from '@claw/shared-settings';

import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { checkoutSessionExpiry } from '../checkout-session-expiry.utility';

const NOW = Date.UTC(2026, 11, 12, 10, 0, 0);

describe('checkoutSessionExpiry', () => {
  it('adds 30 minutes by default, the value of the old CHECKOUT_SESSION_TTL_MS', async () => {
    const settings = await createLoadedSettingsReader();

    expect(checkoutSessionExpiry(settings, NOW)).toEqual(new Date(NOW + 30 * 60 * 1000));
  });

  it('adds the lifetime an admin stored', async () => {
    const settings = await createLoadedSettingsReader(async () => [
      storedRow('payment.checkoutSessionTtlMs', '2700000'),
    ]);

    expect(checkoutSessionExpiry(settings, NOW)).toEqual(new Date(NOW + 2_700_000));
  });

  it('falls back to the default for a stored lifetime outside 10 minutes to 2 hours, and does not clamp it', async () => {
    for (const bad of ['60000', '86400000', 'soon']) {
      const settings = await createLoadedSettingsReader(async () => [
        storedRow('payment.checkoutSessionTtlMs', bad),
      ]);

      expect(checkoutSessionExpiry(settings, NOW)).toEqual(new Date(NOW + 1_800_000));
    }
  });

  it('refuses to open a session while the registry has never been readable (fail closed)', () => {
    expect(() => checkoutSessionExpiry(createSettingsReader(), NOW)).toThrow(SettingsError);
  });

  it('reads the clock when no time is given', async () => {
    const settings = await createLoadedSettingsReader();
    const before = Date.now();

    const expiry = checkoutSessionExpiry(settings).getTime();

    expect(expiry).toBeGreaterThanOrEqual(before + 1_800_000);
    expect(expiry).toBeLessThanOrEqual(Date.now() + 1_800_000);
  });
});
