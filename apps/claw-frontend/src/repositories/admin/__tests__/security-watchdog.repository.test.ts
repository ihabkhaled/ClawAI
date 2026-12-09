import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WatchdogExportDataset } from '@/enums/watchdog-export-dataset.enum';
import { WatchdogExportFormat } from '@/enums/watchdog-export-format.enum';
import { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import {
  acknowledgeWatchdogAlert,
  getWatchdogInsights,
  listWatchdogEvents,
  listWatchdogHeartbeatHistory,
  listWatchdogHeartbeats,
  downloadWatchdogExport,
  searchWatchdogActions,
  searchWatchdogAlerts,
} from '@/repositories/admin/security-watchdog.repository';

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockGetDownload = vi.fn();

vi.mock('@/services/shared/api-client', () => ({
  apiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    getDownload: (...args: unknown[]) => mockGetDownload(...args),
  },
}));

describe('security-watchdog repository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('acknowledges an alert at its encoded path', async () => {
    mockPost.mockResolvedValue({ data: { id: 'a 1', acknowledgedAt: '2026-12-05T00:00:00Z' } });
    const result = await acknowledgeWatchdogAlert('a 1');
    expect(mockPost).toHaveBeenCalledWith('/admin/watchdog/alerts/a%201/ack');
    expect(result).toEqual({ id: 'a 1', acknowledgedAt: '2026-12-05T00:00:00Z' });
  });

  it('lists heartbeats with no query string', async () => {
    mockGet.mockResolvedValue({ data: [] });
    await listWatchdogHeartbeats();
    expect(mockGet).toHaveBeenCalledWith('/admin/watchdog/heartbeats');
  });

  it('searches alerts and translates the service words to the page enums', async () => {
    mockGet.mockResolvedValue({
      data: {
        items: [{ id: 'a', domain: 'db-postgres', severity: 'high', status: 'Stored' }],
        total: 7,
        page: 1,
        pageSize: 25,
        totalPages: 1,
        facets: { verdict: [{ value: 'attack', count: 7 }] },
      },
    });
    const page = await searchWatchdogAlerts({
      q: '-noise',
      severity: ['high', 'low'],
      acknowledged: 'all',
    });
    expect(mockGet).toHaveBeenCalledWith(
      '/admin/watchdog/alerts/search?q=-noise&severity=high%2Clow&acknowledged=all',
    );
    expect(page.items).toMatchObject([
      { domain: 'DB_POSTGRES', severity: 'HIGH', status: 'stored' },
    ]);
    expect(page.total).toBe(7);
    expect(page.facets.verdict).toEqual([{ value: 'attack', count: 7 }]);
    expect(page.facets.status).toEqual([]);
  });

  it('searches actions and translates heartbeats', async () => {
    mockGet.mockResolvedValueOnce({ data: { items: [{ id: 'x', domain: 'nginx' }] } });
    const page = await searchWatchdogActions({ outcome: ['FAILED'], page: 2 });
    expect(mockGet).toHaveBeenCalledWith('/admin/watchdog/actions/search?outcome=FAILED&page=2');
    expect(page.items).toMatchObject([{ domain: 'NGINX' }]);
    mockGet.mockResolvedValueOnce({
      data: [{ domain: 'log', state: 'idle', reason: 'feed-not-wired', message: 'm' }],
    });
    expect(await listWatchdogHeartbeats()).toEqual([
      { domain: 'LOG', state: 'IDLE', reason: 'feed-not-wired', message: 'm' },
    ]);
  });
});

describe('security-watchdog repository: export', () => {
  beforeEach(() => vi.clearAllMocks());

  it('downloads through the authenticated client with the filters, name and truncation flag', async () => {
    const blob = new Blob(['a,b']);
    mockGetDownload.mockResolvedValue({
      data: blob,
      status: 200,
      headers: {
        'content-disposition': 'attachment; filename="watchdog-events-20261207.csv"',
        'x-watchdog-export-truncated': 'true',
      },
    });
    const file = await downloadWatchdogExport(
      WatchdogExportDataset.EVENTS,
      WatchdogExportFormat.CSV,
      { q: 'ssh', verdict: ['incident'] },
    );
    expect(mockGetDownload).toHaveBeenCalledWith(
      '/admin/watchdog/export?dataset=events&format=csv&q=ssh&verdict=incident',
    );
    expect(String(mockGetDownload.mock.calls[0]?.[0])).not.toMatch(/token/i);
    expect(file).toEqual({ blob, filename: 'watchdog-events-20261207.csv', truncated: true });
  });

  it.each([null, 'attachment; filename="../../evil.sh"', 'attachment'])(
    'falls back to its own file name for %s',
    async (disposition) => {
      mockGetDownload.mockResolvedValue({
        data: new Blob(),
        status: 200,
        headers: disposition === null ? {} : { 'content-disposition': disposition },
      });
      const file = await downloadWatchdogExport(
        WatchdogExportDataset.REPORT,
        WatchdogExportFormat.MARKDOWN,
        {},
      );
      expect(file.filename).toBe('watchdog-report.md');
      expect(file.truncated).toBe(false);
    },
  );
});

describe('security-watchdog repository: explorer endpoints', () => {
  beforeEach(() => vi.clearAllMocks());

  it('asks events with the encoded query and defaults a thin answer', async () => {
    mockGet.mockResolvedValue({ data: { items: [{ id: 'e1' }] } });
    const page = await listWatchdogEvents({
      q: 'a b',
      severity: ['low', 'high'],
      page: 2,
      pageSize: 25,
      from: '',
    });
    const url = mockGet.mock.calls[0]?.[0] as string;
    expect(url.startsWith('/admin/watchdog/events?')).toBe(true);
    const params = new URLSearchParams(url.split('?')[1]);
    expect(params.get('q')).toBe('a b');
    expect(params.get('severity')).toBe('low,high');
    expect(params.has('from')).toBe(false);
    expect(page.items).toHaveLength(1);
    expect(page.total).toBe(1);
    expect(page.facets.severity).toEqual([]);
  });

  it('asks the heartbeat history and the insights window', async () => {
    mockGet.mockResolvedValue({
      data: { items: [], total: 0, page: 1, pageSize: 25, totalPages: 1, facets: {} },
    });
    await listWatchdogHeartbeatHistory({ state: ['idle'] });
    expect(mockGet).toHaveBeenCalledWith('/admin/watchdog/heartbeats/history?state=idle');
    mockGet.mockResolvedValue({ data: { window: '7d', totals: { events: 0, bySeverity: {} } } });
    const insights = await getWatchdogInsights(WatchdogInsightsWindow.DAYS_7);
    expect(mockGet).toHaveBeenLastCalledWith('/admin/watchdog/insights?window=7d');
    expect(insights.timeline).toEqual([]);
    expect(insights.anomalies).toEqual([]);
  });
});
