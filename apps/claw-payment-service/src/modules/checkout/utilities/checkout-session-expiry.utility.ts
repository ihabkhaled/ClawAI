import { type CachedSettingsReader } from '@claw/shared-settings';

import { paymentSettingsRegistry } from '../../tunable-settings/settings/payment.settings';

/**
 * When a checkout session opened now stops being payable: now plus the registry's session lifetime
 * (`payment.checkoutSessionTtlMs`, default 30 minutes). Read at creation only. A session keeps the expiry it
 * was given (the value is on its row), so retuning the setting never moves a session that is already open.
 * The key fails closed: with a registry that has never been readable this throws instead of guessing a lifetime.
 */
export function checkoutSessionExpiry(
  settings: CachedSettingsReader,
  nowMs: number = Date.now(),
): Date {
  return new Date(nowMs + settings.get(paymentSettingsRegistry.settings.checkoutSessionTtlMs));
}
