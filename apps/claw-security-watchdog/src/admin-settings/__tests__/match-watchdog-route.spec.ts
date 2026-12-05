import { describe, expect, it } from 'vitest';
import { matchWatchdogRoute } from '../http/match-watchdog-route.js';
import type { WatchdogRoute } from '../types/http-route.types.js';

const routes: WatchdogRoute[] = [
  {
    method: 'GET',
    segments: ['watchdog', 'admin', 'model-roles'],
    handler: async () => ({ status: 200, body: 'list' }),
  },
  {
    method: 'GET',
    segments: ['watchdog', 'admin', 'model-roles', ':role'],
    handler: async () => ({ status: 200, body: 'get' }),
  },
  {
    method: 'PUT',
    segments: ['watchdog', 'admin', 'model-roles', ':role'],
    handler: async () => ({ status: 200, body: 'put' }),
  },
];

describe('matchWatchdogRoute', () => {
  it('matches an exact static route', () => {
    const result = matchWatchdogRoute(routes, 'GET', ['watchdog', 'admin', 'model-roles']);
    expect(result?.params).toEqual({});
  });

  it('matches and extracts a param segment', () => {
    const result = matchWatchdogRoute(routes, 'GET', [
      'watchdog',
      'admin',
      'model-roles',
      'triage',
    ]);
    expect(result?.params).toEqual({ role: 'triage' });
  });

  it('decodes a percent-encoded param segment', () => {
    const result = matchWatchdogRoute(routes, 'GET', ['watchdog', 'admin', 'model-roles', 'a%2Fb']);
    expect(result?.params).toEqual({ role: 'a/b' });
  });

  it('respects method when segments match', () => {
    const result = matchWatchdogRoute(routes, 'PUT', [
      'watchdog',
      'admin',
      'model-roles',
      'triage',
    ]);
    expect(result?.route.method).toBe('PUT');
  });

  it('returns undefined for no matching route', () => {
    expect(
      matchWatchdogRoute(routes, 'DELETE', ['watchdog', 'admin', 'model-roles', 'triage']),
    ).toBeUndefined();
    expect(matchWatchdogRoute(routes, 'GET', ['nope'])).toBeUndefined();
  });

  it('returns undefined when segment count differs', () => {
    expect(
      matchWatchdogRoute(routes, 'GET', ['watchdog', 'admin', 'model-roles', 'x', 'extra']),
    ).toBeUndefined();
  });
});
