import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getWatchdogAlertDetail,
  listWatchdogEvents,
  searchWatchdogAlerts,
} from '@/repositories/admin/security-watchdog.repository';

const mockGet = vi.fn();

vi.mock('@/services/shared/api-client', () => ({
  apiClient: { get: (...args: unknown[]) => mockGet(...args) },
}));

const wireAlert = { id: 'a 1', domain: 'nginx', severity: 'high' };

describe('security-watchdog repository: outcomes and alert detail', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends the outcome filter and normalises the alert fields and facet', async () => {
    mockGet.mockResolvedValue({
      data: {
        items: [
          {
            ...wireAlert,
            outcome: 'Served',
            source: '1.2.3.4',
            outcomeCounts: { served: 2, x: 'y' },
          },
          wireAlert,
        ],
        facets: { outcome: [{ value: 'served', count: 2 }] },
      },
    });
    const page = await searchWatchdogAlerts({ outcome: ['served', 'unknown'] });
    expect(mockGet).toHaveBeenCalledWith('/admin/watchdog/alerts/search?outcome=served%2Cunknown');
    expect(page.items[0]).toMatchObject({
      outcome: 'served',
      source: '1.2.3.4',
      outcomeCounts: { served: 2 },
    });
    expect(page.items[1]).toMatchObject({ outcome: null, source: null, outcomeCounts: {} });
    expect(page.facets.outcome).toEqual([{ value: 'served', count: 2 }]);
  });

  it('gives every event an outcome or null', async () => {
    mockGet.mockResolvedValue({
      data: { items: [{ id: 'e1', outcome: 'refused' }, { id: 'e2' }] },
    });
    const page = await listWatchdogEvents({});
    expect(page.items.map((event) => event.outcome)).toEqual(['refused', null]);
    expect(page.facets.outcome).toEqual([]);
  });

  it('reads a detail at its encoded path', async () => {
    mockGet.mockResolvedValue({
      data: {
        alert: wireAlert,
        evidence: { path: '/.env', status: 404, matches: [{ category: 'c', part: 'path' }, null] },
        guidance: { title: 'T' },
        context: { windowHours: 24, relatedAlerts: 1, bans: [{ at: 'x', jail: 'j' }] },
      },
    });
    const detail = await getWatchdogAlertDetail('a 1');
    expect(mockGet).toHaveBeenCalledWith('/admin/watchdog/alerts/a%201');
    expect(detail.alert).toMatchObject({ domain: 'NGINX', severity: 'HIGH' });
    expect(detail.evidence).toMatchObject({
      path: '/.env',
      status: 404,
      method: null,
      bytesSent: null,
      matches: [{ category: 'c', part: 'path', pattern: '' }],
    });
    expect(detail.guidance).toMatchObject({ title: 'T', meaning: '' });
    expect(detail.context).toMatchObject({
      relatedAlerts: 1,
      relatedEvents: null,
      bans: [{ at: 'x', jail: 'j' }],
      signedInAt: null,
      adminAccessAt: null,
    });
  });

  it.each([{}, { evidence: null, guidance: null, context: null }])(
    'defaults missing parts of %j to null',
    async (parts) => {
      mockGet.mockResolvedValue({ data: { alert: wireAlert, ...parts } });
      const detail = await getWatchdogAlertDetail('a');
      expect(detail).toMatchObject({ evidence: null, guidance: null, context: null });
    },
  );

  it('rejects an answer with no alert', async () => {
    mockGet.mockResolvedValue({ data: null });
    await expect(getWatchdogAlertDetail('a')).rejects.toThrow('watchdog-alert-detail-malformed');
  });
});
