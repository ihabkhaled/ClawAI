import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@claw/shared-types';
import { handleAckAlert, handleListAlerts } from '../admin-watchdog-alerts.routes';
import { HttpError } from '../http-error';
import { FakeAlertStore } from '../../__tests__/support/fake-alert-store';
import { TEST_JWT_SECRET, signTestAccessToken } from './support/sign-test-token';

// These specs prove each route's own behaviour. The live session check is answered "valid"
// here and proven on its own in authenticate-live-admin.spec.ts.
vi.mock('../session-state-lookup', () => ({
  lookupSessionState: vi.fn(async () => ({ revoked: false, passwordChangeSatisfied: false })),
}));

const ADMIN_TOKEN_HEADER = () =>
  `Bearer ${signTestAccessToken({ role: UserRole.ADMIN, sub: 'admin-7' })}`;

describe('GET /api/admin/watchdog/alerts', () => {
  beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
  });
  afterEach(() => {
    delete process.env['JWT_SECRET'];
  });

  it('refuses an unauthenticated request', async () => {
    const store = new FakeAlertStore();
    await expect(handleListAlerts(undefined, null, store)).rejects.toThrow(HttpError);
  });

  it('returns only unacknowledged alerts, newest first', async () => {
    const store = new FakeAlertStore();
    await store.createIfNew({
      findingId: 'f1',
      recommendedAction: 'alert',
      severity: 'high',
      explanation: 'first',
      confidence: 0.9,
      isLikelyRealThreat: true,
      domain: 'log',
      source: 'x',
      detectedAt: new Date('2026-12-01T00:00:00.000Z'),
    });
    const second = await store.createIfNew({
      findingId: 'f2',
      recommendedAction: 'alert',
      severity: 'high',
      explanation: 'second',
      confidence: 0.9,
      isLikelyRealThreat: true,
      domain: 'log',
      source: 'y',
      detectedAt: new Date('2026-12-02T00:00:00.000Z'),
    });
    if (second !== null) {
      await store.acknowledge(second._id, 'admin-7');
    }

    const result = await handleListAlerts(ADMIN_TOKEN_HEADER(), null, store);

    expect(result.statusCode).toBe(200);
    const body = result.body as { findingId: string }[];
    expect(body).toHaveLength(1);
    expect(body[0]?.findingId).toBe('f1');
  });

  it('passes the collapse fields and new statuses through, and tolerates legacy rows', async () => {
    const store = new FakeAlertStore();
    const base = {
      recommendedAction: 'alert' as const,
      severity: 'low' as const,
      confidence: 0.5,
      isLikelyRealThreat: null,
      domain: 'nginx',
      source: 's',
      detectedAt: new Date('2026-12-01T00:00:00.000Z'),
    };
    const legacy = await store.createIfNew({ ...base, findingId: 'legacy', explanation: 'old' });
    const collapsed = await store.createIfNew({
      ...base,
      findingId: 'new',
      explanation: 'many',
      occurrenceCount: 7,
      firstSeenAt: new Date('2026-12-01T00:00:00.000Z'),
      lastSeenAt: new Date('2026-12-02T00:00:00.000Z'),
    });
    for (const [alert, outcome] of [
      [legacy, 'email-failed'],
      [collapsed, 'stored'],
    ] as const) {
      if (alert === null) continue;
      await store.claimForImmediateEmail(alert._id);
      await store.markEmailOutcome(alert._id, outcome);
    }

    const result = await handleListAlerts(ADMIN_TOKEN_HEADER(), null, store);
    const body = result.body as Record<string, unknown>[];
    const old = body.find((a) => a['findingId'] === 'legacy');
    const fresh = body.find((a) => a['findingId'] === 'new');
    expect(old?.['status']).toBe('email-failed');
    expect(old).not.toHaveProperty('occurrenceCount');
    expect(fresh?.['status']).toBe('stored');
    expect(fresh).toMatchObject({ occurrenceCount: 7 });
    expect(JSON.parse(JSON.stringify(fresh))['lastSeenAt']).toBe('2026-12-02T00:00:00.000Z');
  });

  it('refuses an out-of-range limit', async () => {
    const store = new FakeAlertStore();
    await expect(handleListAlerts(ADMIN_TOKEN_HEADER(), '500', store)).rejects.toThrow(HttpError);
  });
});

describe('POST /api/admin/watchdog/alerts/:id/ack', () => {
  beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
  });
  afterEach(() => {
    delete process.env['JWT_SECRET'];
  });

  it('refuses an unauthenticated request', async () => {
    const store = new FakeAlertStore();
    await expect(handleAckAlert(undefined, 'some-id', store)).rejects.toThrow(HttpError);
  });

  it('acknowledges an existing alert as the calling admin', async () => {
    const store = new FakeAlertStore();
    const created = await store.createIfNew({
      findingId: 'f1',
      recommendedAction: 'alert',
      severity: 'high',
      explanation: 'first',
      confidence: 0.9,
      isLikelyRealThreat: true,
      domain: 'log',
      source: 'x',
      detectedAt: new Date(),
    });

    const result = await handleAckAlert(ADMIN_TOKEN_HEADER(), created?._id ?? '', store);

    expect(result.statusCode).toBe(200);
    const body = result.body as { acknowledged: boolean; acknowledgedByUserId: string | null };
    expect(body.acknowledged).toBe(true);
    expect(body.acknowledgedByUserId).toBe('admin-7');
  });

  it('answers 404 for an unknown alert id', async () => {
    const store = new FakeAlertStore();
    await expect(
      handleAckAlert(ADMIN_TOKEN_HEADER(), 'does-not-exist', store),
    ).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('answers 400 for a blank alert id', async () => {
    const store = new FakeAlertStore();
    await expect(handleAckAlert(ADMIN_TOKEN_HEADER(), '  ', store)).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});
