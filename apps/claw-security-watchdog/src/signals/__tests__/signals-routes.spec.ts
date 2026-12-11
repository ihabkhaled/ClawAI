import type { IncomingMessage } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@claw/shared-types';

import {
  TEST_JWT_SECRET,
  signTestAccessToken,
} from '../../alerting/http/__tests__/support/sign-test-token';
import type { SessionStateLookup } from '../../alerting/http/session-state-lookup';
import type { SignalsReaderPort } from '../signals-overview.types';
import { routeSignals, SIGNALS_PATH } from '../signals.routes';

const bearer = (role: UserRole): string => `Bearer ${signTestAccessToken({ role })}`;
const live: SessionStateLookup = async () => ({ revoked: false, passwordChangeSatisfied: false });
const request = (authorization?: string, method = 'GET'): IncomingMessage =>
  ({ method, headers: { authorization } }) as unknown as IncomingMessage;
const url = (query = '', path = SIGNALS_PATH): URL => new URL(`http://watchdog${path}${query}`);

describe('routeSignals', () => {
  const read = vi.fn<SignalsReaderPort['read']>(async () => ({
    decoys: [],
    sessions: [],
    accounts: [],
    signInFeed: { lastSuccessAt: null, error: null },
    secrets: [],
    responseScan: null,
    rateLimits: { budgets: [], addresses: [] },
    bots: { classes: [], names: [], addresses: [] },
    outbound: [],
  }));
  const deps = { reader: { read }, sessions: live, now: () => new Date('2026-12-10T12:00:00Z') };

  beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    read.mockClear();
  });
  afterEach(() => {
    delete process.env['JWT_SECRET'];
  });

  it('refuses a caller with no token or without admin rights, reading nothing', async () => {
    await expect(routeSignals(request(), url(), deps)).rejects.toMatchObject({ statusCode: 401 });
    await expect(routeSignals(request(bearer(UserRole.USER)), url(), deps)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(read).not.toHaveBeenCalled();
  });

  it('reads the asked window for an admin', async () => {
    const result = await routeSignals(request(bearer(UserRole.ADMIN)), url('?window=7d'), deps);
    expect(result).toMatchObject({ statusCode: 200, body: { window: '7d', decoys: [] } });
    expect(read).toHaveBeenCalledWith(new Date('2026-12-03T12:00:00Z'));
  });

  it('rejects an unknown window', async () => {
    await expect(
      routeSignals(request(bearer(UserRole.ADMIN)), url('?window=1y'), deps),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('is not its route for another path or method', async () => {
    expect(await routeSignals(request(undefined, 'POST'), url(), deps)).toBeNull();
    expect(await routeSignals(request(), url('', `${SIGNALS_PATH}/x`), deps)).toBeNull();
  });
});
