import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { SearchProviderAuditEvent } from '../../../../common/enums/search-provider-audit-event.enum';
import { CREDIT_OUT_VALIDATION_ERROR } from '../../constants/search-provider-audit.constants';
import { SearchProviderCreditRecheckService } from '../search-provider-credit-recheck.service';
import { SearchProviderCreditService } from '../search-provider-credit.service';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';

const NOW = new Date('2026-12-17T12:00:00Z');
const row = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  name: 'SerpAPI Yandex',
  kind: 'SERPAPI',
  vendor: 'serpapi',
  enabled: true,
  validationError: null,
  creditExhaustedAt: new Date('2026-12-10T00:00:00Z'),
  ...over,
});

describe('SearchProviderCreditRecheckService', () => {
  let claim: Mock;
  let update: Mock;
  let healthCheck: Mock;
  let reset: Mock;
  let record: Mock;
  let buildContext: Mock;

  const build = async (minutes?: string) => {
    const settings = await createLoadedSettingsReader(async () =>
      minutes === undefined ? [] : [storedRow('research.search.creditRecheckMinutes', minutes)],
    );
    return new SearchProviderCreditRecheckService(
      { claimCreditRechecks: claim, update } as never,
      { buildContext } as never,
      { getAdapter: () => ({ healthCheck }) } as never,
      { reset } as never,
      { record } as never,
      settings,
    );
  };

  beforeEach(() => {
    claim = vi.fn(async () => [row()]);
    update = vi.fn(async () => ({}));
    healthCheck = vi.fn(async () => ({ healthy: true, latencyMs: 1 }));
    reset = vi.fn();
    record = vi.fn();
    buildContext = vi.fn(async () => ({}));
  });

  it('claims only marks older than the setting, and brings back a row whose vendor answers again', async () => {
    const service = await build('60');
    expect(await service.runOnce(NOW)).toBe(1);
    expect(claim).toHaveBeenCalledWith(new Date(NOW.getTime() - 60 * 60_000), NOW);
    expect(update).toHaveBeenCalledWith('p1', { creditExhaustedAt: null });
    expect(reset).toHaveBeenCalledWith('p1');
    expect(record).toHaveBeenCalledWith(
      SearchProviderAuditEvent.CREDIT_CLEARED,
      'system',
      expect.objectContaining({ providerId: 'p1' }),
    );
  });

  it('defaults to six hours', async () => {
    await (await build()).runOnce(NOW);
    expect(claim).toHaveBeenCalledWith(new Date(NOW.getTime() - 360 * 60_000), NOW);
  });

  it('leaves the mark when the vendor is still empty (the claim already moved it forward)', async () => {
    healthCheck.mockResolvedValue({ healthy: false, latencyMs: 1, errorMessage: 'HTTP 429' });
    expect(await (await build('60')).runOnce(NOW)).toBe(0);
    expect(update).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it('switches back on only a row that was switched off for credit and still says so', async () => {
    claim.mockResolvedValue([
      row({ id: 'v1', enabled: false, validationError: CREDIT_OUT_VALIDATION_ERROR }),
      row({ id: 'v2', enabled: false, validationError: 'Disabled by an admin' }),
    ]);
    await (await build('60')).runOnce(NOW);
    expect(update).toHaveBeenCalledWith('v1', {
      creditExhaustedAt: null,
      enabled: true,
      validationError: null,
    });
    expect(update).toHaveBeenCalledWith('v2', { creditExhaustedAt: null });
  });

  it('does nothing at 0 minutes, and a failing row or a failing claim never throws', async () => {
    const off = await build('0');
    expect(await off.runOnce(NOW)).toBe(0);
    expect(claim).not.toHaveBeenCalled();
    const service = await build('60');
    buildContext.mockRejectedValueOnce(new Error('decrypt failed'));
    expect(await service.runOnce(NOW)).toBe(0);
    claim.mockRejectedValueOnce(new Error('db down'));
    expect(await service.runOnce(NOW)).toBe(0);
  });
});

describe('SearchProviderCreditService.markExhausted', () => {
  const provider = { id: 'p1', name: 'Vendor row', vendor: 'apify' } as never;

  it('marks, audits and tells the admins once; a row already marked adds nothing', async () => {
    const markCreditExhausted = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const record = vi.fn();
    const publishConfirmed = vi.fn(async () => {});
    const service = new SearchProviderCreditService(
      { markCreditExhausted, findActiveByVendor: vi.fn(async () => []) } as never,
      { record } as never,
      { publishConfirmed } as never,
    );
    await service.markExhausted(provider);
    await service.markExhausted(provider);
    expect(markCreditExhausted).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenCalledTimes(1);
    expect(publishConfirmed).toHaveBeenCalledTimes(1);
  });

  it('never throws when the database or the broker fails', async () => {
    const service = new SearchProviderCreditService(
      { markCreditExhausted: vi.fn().mockRejectedValue(new Error('db')) } as never,
      { record: vi.fn() } as never,
    );
    await expect(service.markExhausted(provider)).resolves.toBeUndefined();
  });
});

describe('SearchProviderCreditRecheckService schedule', () => {
  it('runs its round on the timer in an API process, and stops at shutdown', async () => {
    vi.useFakeTimers();
    try {
      const claim = vi.fn(async () => []);
      const service = new SearchProviderCreditRecheckService(
        { claimCreditRechecks: claim } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      service.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(300_000);
      expect(claim).toHaveBeenCalledTimes(1);
      service.onModuleDestroy();
      await vi.advanceTimersByTimeAsync(900_000);
      expect(claim).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
