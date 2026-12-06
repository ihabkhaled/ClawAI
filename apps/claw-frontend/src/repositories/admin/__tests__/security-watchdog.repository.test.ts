import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  acknowledgeWatchdogAlert,
  listWatchdogActions,
  listWatchdogAlerts,
  listWatchdogHeartbeats,
} from '@/repositories/admin/security-watchdog.repository';

const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock('@/services/shared/api-client', () => ({
  apiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

describe('security-watchdog repository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists alerts with the requested limit', async () => {
    mockGet.mockResolvedValue({ data: [] });
    await listWatchdogAlerts(100);
    expect(mockGet).toHaveBeenCalledWith('/admin/watchdog/alerts?limit=100');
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

  it('lists actions with the default limit when none is given', async () => {
    mockGet.mockResolvedValue({ data: [] });
    await listWatchdogActions({});
    expect(mockGet).toHaveBeenCalledWith('/admin/watchdog/actions?limit=50');
  });

  it('lists actions with a given limit', async () => {
    mockGet.mockResolvedValue({ data: [] });
    await listWatchdogActions({ limit: 10 });
    expect(mockGet).toHaveBeenCalledWith('/admin/watchdog/actions?limit=10');
  });

  it('translates the service words to the page enums, for alerts, heartbeats and actions', async () => {
    mockGet.mockResolvedValueOnce({
      data: [
        { id: 'a', domain: 'db-postgres', severity: 'high', explanation: 'x', createdAt: 't' },
      ],
    });
    mockGet.mockResolvedValueOnce({
      data: [{ domain: 'log', state: 'idle', reason: 'feed-not-wired', message: 'm' }],
    });
    mockGet.mockResolvedValueOnce({ data: [{ id: 'x', domain: 'nginx', outcome: 'SIMULATED' }] });

    expect(await listWatchdogAlerts(10)).toMatchObject([
      { domain: 'DB_POSTGRES', severity: 'HIGH' },
    ]);
    expect(await listWatchdogHeartbeats()).toEqual([
      { domain: 'LOG', state: 'IDLE', reason: 'feed-not-wired', message: 'm' },
    ]);
    expect(await listWatchdogActions({})).toMatchObject([{ domain: 'NGINX' }]);
  });
});
