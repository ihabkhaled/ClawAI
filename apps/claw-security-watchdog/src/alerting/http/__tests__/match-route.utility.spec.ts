import { describe, expect, it } from 'vitest';
import { matchWatchdogAlertsRoute } from '../match-route.utility';

describe('matchWatchdogAlertsRoute', () => {
  it('matches GET /api/admin/watchdog/alerts', () => {
    expect(matchWatchdogAlertsRoute('GET', '/api/admin/watchdog/alerts')).toEqual({ kind: 'list' });
  });

  it('matches POST /api/admin/watchdog/alerts/:id/ack and decodes the id', () => {
    expect(matchWatchdogAlertsRoute('POST', '/api/admin/watchdog/alerts/abc%20def/ack')).toEqual({
      kind: 'ack',
      id: 'abc def',
    });
  });

  it('does not match the ack path with the wrong method', () => {
    expect(matchWatchdogAlertsRoute('GET', '/api/admin/watchdog/alerts/abc/ack')).toBeNull();
  });

  it('matches GET heartbeats and actions, and no other method', () => {
    expect(matchWatchdogAlertsRoute('GET', '/api/admin/watchdog/heartbeats')).toEqual({
      kind: 'heartbeats',
    });
    expect(matchWatchdogAlertsRoute('GET', '/api/admin/watchdog/actions')).toEqual({
      kind: 'actions',
    });
    expect(matchWatchdogAlertsRoute('POST', '/api/admin/watchdog/actions')).toBeNull();
  });

  it('does not match an unrelated path', () => {
    expect(matchWatchdogAlertsRoute('GET', '/api/admin/other')).toBeNull();
  });
});
