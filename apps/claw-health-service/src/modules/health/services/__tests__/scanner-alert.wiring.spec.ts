import { Test } from '@nestjs/testing';

import { HealthModule } from '../../health.module';
import { readStoredSince } from '../../utilities/scanner-alert.utility';
import { ScannerAlertService } from '../scanner-alert.service';

describe('a tampered incident record', () => {
  it('never reaches the mail body as written', () => {
    expect(readStoredSince('sent|<img src=x onerror=alert(1)>')).toBe('unknown');
    expect(readStoredSince('sent|2026-12-03T00:00:00.000Z')).toBe('2026-12-03T00:00:00.000Z');
    expect(readStoredSince('garbage')).toBe('unknown');
    expect(readStoredSince(null)).toBeNull();
  });
});

describe('scanner alert wiring', () => {
  it('is registered in the health module and its timer stops on shutdown', async () => {
    vi.useFakeTimers();
    try {
      const module = await Test.createTestingModule({ imports: [HealthModule] }).compile();
      await module.init();
      expect(module.get(ScannerAlertService)).toBeInstanceOf(ScannerAlertService);
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      await module.close();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
