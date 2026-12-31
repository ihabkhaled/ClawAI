import { describe, expect, it, vi } from 'vitest';

import { ResearchMetricsService } from '../../metrics/services/research-metrics.service';
import { DEEP_GAUGE_NAMES } from '../constants/deep-gauges.constants';
import { DeepGaugesService } from '../services/deep-gauges.service';
import { renderGauges } from '../utilities/deep-gauges.utility';
import type { DeepGaugeSnapshot } from '../types/deep-dashboard.types';

const NOW = new Date('2026-12-17T12:00:00Z');

const snapshot = (patch: Partial<DeepGaugeSnapshot> = {}): DeepGaugeSnapshot => ({
  waiting: 3,
  running: 1,
  writing: 0,
  oldestQueuedSeconds: 120,
  oldestDueSeconds: null,
  oldestUnsettledSeconds: 900,
  unknownPriceRule: 0,
  providersOutOfCredit: 1,
  databaseSizeBytes: 5_000_000,
  pagesAttempted7d: 100,
  searchesSent7d: 40,
  jobsEnded7d: 10,
  k1PageSuccess7d: 0.9,
  k2SearchSuccess7d: null,
  k3JobSuccess7d: 1,
  stuckJobs: 0,
  overspentJobs: 0,
  underSuccessLineJobs: 0,
  platformFaultRefunds: 0,
  ...patch,
});

describe('renderGauges', () => {
  it('writes every present gauge and leaves a null one out', () => {
    const text = renderGauges(snapshot());
    expect(text).toContain(`${DEEP_GAUGE_NAMES.waiting} 3\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.oldestUnsettledSeconds} 900\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.k1PageSuccess7d} 0.9\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.gaugesOk} 1\n`);
    expect(text).not.toContain(`\n${DEEP_GAUGE_NAMES.oldestDueSeconds} `);
    expect(text).not.toContain(`\n${DEEP_GAUGE_NAMES.k2SearchSuccess7d} `);
  });

  it('writes only the failure flag when nothing could be read', () => {
    expect(renderGauges(null)).toContain(`${DEEP_GAUGE_NAMES.gaugesOk} 0\n`);
    expect(renderGauges(null)).not.toContain(DEEP_GAUGE_NAMES.waiting);
  });

  it('only ever names gauges that are declared', () => {
    const declared = new Set<string>(Object.values(DEEP_GAUGE_NAMES));
    const named = renderGauges(snapshot()).match(/^claw_research_[a-z_0-9]+(?= )/gmu) ?? [];
    expect(named.length).toBeGreaterThan(5);
    for (const name of named) {
      expect(declared.has(name)).toBe(true);
    }
  });
});

describe('DeepGaugesService', () => {
  const build = () => {
    const metrics = new ResearchMetricsService();
    const dashboard = {
      queue: vi.fn().mockResolvedValue({
        queued: 2,
        running: 0,
        writing: 1,
        oldestQueuedAt: new Date('2026-12-17T11:58:00Z'),
      }),
      coverage: vi.fn().mockResolvedValue({
        pagesAttempted: 10,
        pagesRead: 9,
        pagesReplaced: 0,
        pagesBlocked: 0,
        searchesSent: 4,
        searchesAnswered: 4,
        costMicroUsd: 0,
        vendorCostMicroUsd: 0,
      }),
      statusByPlan: vi.fn().mockResolvedValue([
        { planSlug: 'pro', status: 'COMPLETED', count: 9 },
        { planSlug: 'pro', status: 'FAILED', count: 1 },
      ]),
    };
    const gauges = {
      oldestDueSince: vi.fn().mockResolvedValue(new Date('2026-12-17T11:50:00Z')),
      oldestUnsettledSince: vi.fn().mockResolvedValue(null),
      unknownPriceRule: vi.fn().mockResolvedValue(4),
      providersOutOfCredit: vi.fn().mockResolvedValue(2),
      databaseSizeBytes: vi.fn().mockResolvedValue(123),
      stuckJobs: vi.fn().mockResolvedValue(1),
      overspentJobs: vi.fn().mockResolvedValue(2),
      underSuccessLine: vi.fn().mockResolvedValue(3),
      platformFaultRefunds: vi.fn().mockResolvedValue(4),
    };
    const service = new DeepGaugesService(metrics, dashboard as never, gauges as never);
    service.onModuleInit();
    return { metrics, service, dashboard, gauges };
  };

  it('serves the gauges on the research metrics endpoint once read', async () => {
    const { metrics, service } = build();
    await service.refresh(NOW);
    const text = metrics.render();
    expect(text).toContain(`${DEEP_GAUGE_NAMES.waiting} 2\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.oldestQueuedSeconds} 120\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.oldestDueSeconds} 600\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.unknownPriceRule} 4\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.providersOutOfCredit} 2\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.databaseSizeBytes} 123\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.k1PageSuccess7d} 0.9\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.k3JobSuccess7d} 0.9\n`);
    expect(text).not.toContain(`\n${DEEP_GAUGE_NAMES.oldestUnsettledSeconds} `);
  });

  it('counts the per-job alerts at the default thresholds and serves them', async () => {
    const { metrics, service, gauges } = build();
    await service.refresh(NOW);
    const dayAgo = new Date(NOW.getTime() - 24 * 3_600_000);
    expect(gauges.stuckJobs).toHaveBeenCalledWith(new Date(NOW.getTime() - 3_600_000));
    expect(gauges.overspentJobs).toHaveBeenCalledWith(dayAgo, 10);
    expect(gauges.underSuccessLine).toHaveBeenCalledWith(dayAgo, 30);
    expect(gauges.platformFaultRefunds).toHaveBeenCalledWith(dayAgo);
    const text = metrics.render();
    expect(text).toContain(`${DEEP_GAUGE_NAMES.stuckJobs} 1\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.overspentJobs} 2\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.underSuccessLineJobs} 3\n`);
    expect(text).toContain(`${DEEP_GAUGE_NAMES.platformFaultRefunds} 4\n`);
  });

  it('writes nothing before the first read, and reports failure after a failed one', async () => {
    const { service, gauges } = build();
    gauges.databaseSizeBytes.mockRejectedValue(new Error('down'));
    expect(service.render(0)).not.toContain(DEEP_GAUGE_NAMES.gaugesOk);
    await service.refresh(NOW);
    expect(service.render(NOW.getTime())).toContain(`${DEEP_GAUGE_NAMES.gaugesOk} 0\n`);
  });

  it('reads at most once inside the cache window', async () => {
    const { service, dashboard } = build();
    await service.refresh(NOW);
    service.render(NOW.getTime() + 1000);
    service.render(NOW.getTime() + 2000);
    expect(dashboard.queue).toHaveBeenCalledTimes(1);
  });
});
