import { describe, expect, it, vi } from 'vitest';

import { DeepVendorSpendSource } from '../enums/deep-vendor-spend-source.enum';
import { DeepVendorLiveSpendService } from '../services/deep-vendor-live-spend.service';
import type { DeepVendorLedgerSpendService } from '../services/deep-vendor-ledger-spend.service';
import type { VendorReadSettingsService } from '../../vendor-read/services/vendor-read-settings.service';
import type { VendorSpendService } from '../../vendor-read/services/vendor-spend.service';

const NOW = new Date('2026-12-17T12:00:00Z');
const LEDGER = { spentMicroUsd: 40, capMicroUsd: null, source: DeepVendorSpendSource.JOBS_LEDGER };

function build(live: number | null) {
  const spend = { daySpent: vi.fn().mockResolvedValue(live) };
  const settings = { caps: vi.fn().mockReturnValue({ dayMicroUsd: 5_000_000 }) };
  const ledger = { today: vi.fn().mockResolvedValue(LEDGER) };
  const service = new DeepVendorLiveSpendService(
    spend as unknown as VendorSpendService,
    settings as unknown as VendorReadSettingsService,
    ledger as unknown as DeepVendorLedgerSpendService,
  );
  return { service, ledger };
}

describe('DeepVendorLiveSpendService', () => {
  it('shows the live counter with the daily cap', async () => {
    const { service, ledger } = build(1_250_000);
    expect(await service.today(NOW)).toEqual({
      spentMicroUsd: 1_250_000,
      capMicroUsd: 5_000_000,
      source: DeepVendorSpendSource.LIVE_COUNTER,
    });
    expect(ledger.today).not.toHaveBeenCalled();
  });

  it('shows a real zero when nothing was spent today', async () => {
    const { service } = build(0);
    expect((await service.today(NOW)).spentMicroUsd).toBe(0);
  });

  it('falls back to the jobs ledger with no cap when the counter cannot be read, never to zero', async () => {
    const { service } = build(null);
    expect(await service.today(NOW)).toEqual(LEDGER);
  });
});
