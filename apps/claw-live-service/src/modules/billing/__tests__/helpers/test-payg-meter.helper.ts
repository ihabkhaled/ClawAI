import { PaygMeter } from '@claw/shared-entitlements';
import { afterEach } from 'vitest';

const open = new Set<PaygMeter>();

// The meter repeats an unconfirmed settle seconds later, through the global fetch. Test files share a
// worker, so a meter left running calls the fetch stub of a file that runs after it.
afterEach(() => {
  for (const meter of open) meter.onModuleDestroy();
  open.clear();
});

/** The real PaygMeter over a fake auth, stopped when the test ends. */
export function testPaygMeter(authServiceUrl = 'http://auth.test'): PaygMeter {
  const meter = new PaygMeter({ authServiceUrl, interServiceToken: 'token' });
  open.add(meter);
  return meter;
}
