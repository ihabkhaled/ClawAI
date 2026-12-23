import { vi } from 'vitest';
import { fileReservationKey, runWithFileAllowance } from '../file-allowance';
import { EntitlementsAdapter, type FeatureReservation } from '../entitlements-adapter';

const build = (reservation: FeatureReservation) => ({
  reserveFeatureUsage: vi.fn().mockResolvedValue(reservation),
  settleFeatureUsage: vi.fn(),
});

const base = { userId: 'u1', feature: 'FILE_TRANSFORM' as const, requestId: 'file:m1:0:0' };
const held: FeatureReservation = { allowed: true, reservationId: 'r1' };

describe('fileReservationKey', () => {
  const parts = { userMessageId: 'm1', operationIndex: 0, regenerateCounter: 0 };

  it('is stable for a retry and new for a regenerate or another file', () => {
    expect(fileReservationKey(parts)).toBe('file:m1:0:0');
    expect(fileReservationKey(parts)).toBe(fileReservationKey({ ...parts }));
    expect(fileReservationKey({ ...parts, regenerateCounter: 1 })).not.toBe('file:m1:0:0');
    expect(fileReservationKey({ ...parts, operationIndex: 1 })).not.toBe('file:m1:0:0');
  });

  it.each([
    { userMessageId: '' },
    { userMessageId: 'x'.repeat(300) },
    { operationIndex: -1 },
    { operationIndex: 0.5 },
    { regenerateCounter: Number.NaN },
  ])('refuses %o', (bad) => {
    expect(() => fileReservationKey({ ...parts, ...bad })).toThrow(RangeError);
  });
});

describe('runWithFileAllowance', () => {
  it('counts a verified file', async () => {
    const adapter = build(held);
    const work = vi.fn().mockResolvedValue({ verified: true, value: 'f' });

    await expect(runWithFileAllowance({ ...base, adapter, work })).resolves.toEqual({
      allowed: true,
      verified: true,
      value: 'f',
    });
    expect(adapter.reserveFeatureUsage).toHaveBeenCalledWith(base);
    expect(adapter.settleFeatureUsage).toHaveBeenCalledWith('r1', 'CONSUME');
  });

  it('gives the slot back for an unverified file', async () => {
    const adapter = build(held);
    const work = vi.fn().mockResolvedValue({ verified: false, value: null });

    await runWithFileAllowance({ ...base, adapter, work });

    expect(adapter.settleFeatureUsage).toHaveBeenCalledWith('r1', 'RELEASE');
  });

  it('gives the slot back when the work throws, and rethrows', async () => {
    const adapter = build(held);
    const work = vi.fn().mockRejectedValue(new Error('corrupt input'));

    await expect(runWithFileAllowance({ ...base, adapter, work })).rejects.toThrow('corrupt input');
    expect(adapter.settleFeatureUsage).toHaveBeenCalledWith('r1', 'RELEASE', {
      code: 'INTERNAL_ERROR',
    });
  });

  it('says how a try without a file ended when the work knows it (ADR-319)', async () => {
    const adapter = build(held);
    const work = vi
      .fn()
      .mockResolvedValue({ verified: false, value: () => 0, releaseCode: 'ENGINE_UNAVAILABLE' });

    await runWithFileAllowance({ ...base, adapter, work });

    expect(adapter.settleFeatureUsage).toHaveBeenCalledWith('r1', 'RELEASE', {
      code: 'ENGINE_UNAVAILABLE',
    });
  });

  it('never runs refused work', async () => {
    const reservation: FeatureReservation = {
      allowed: false,
      reason: 'FEATURE_TRIAL_EXHAUSTED',
      used: 20,
      limit: 20,
      window: 'DAY',
    };
    const adapter = build(reservation);
    const work = vi.fn();

    await expect(runWithFileAllowance({ ...base, adapter, work })).resolves.toEqual({
      allowed: false,
      reservation,
    });
    expect(work).not.toHaveBeenCalled();
    expect(adapter.settleFeatureUsage).not.toHaveBeenCalled();
  });

  it.each(['RESERVED', 'CONSUMED'])(
    'does not run or settle a delivery whose first run is already %s',
    async (existing) => {
      const adapter = build({ ...held, existing } as FeatureReservation);
      const work = vi.fn();

      await expect(runWithFileAllowance({ ...base, adapter, work })).resolves.toEqual({
        allowed: false,
        duplicate: existing,
      });
      expect(work).not.toHaveBeenCalled();
      expect(adapter.settleFeatureUsage).not.toHaveBeenCalled();
    },
  );

  it('runs the work of a new hold', async () => {
    const adapter = build({ ...held, existing: null } as FeatureReservation);
    const work = vi.fn().mockResolvedValue({ verified: true, value: 1 });

    await expect(runWithFileAllowance({ ...base, adapter, work })).resolves.toMatchObject({
      allowed: true,
    });
  });

  it.each([
    [true, 'CONSUME', 1],
    [false, 'RELEASE', 0],
  ])('reports a delivered file that was not counted (verified %s)', async (verified, _, times) => {
    const adapter = build(held);
    adapter.settleFeatureUsage.mockResolvedValue({ settled: false });
    const onSettleError = vi.fn();
    const work = vi.fn().mockResolvedValue({ verified, value: 1 });

    await runWithFileAllowance({ ...base, adapter, work, onSettleError });

    expect(onSettleError).toHaveBeenCalledTimes(times);
  });

  it('settles nothing for an unmetered caller', async () => {
    const adapter = build({ allowed: true, reservationId: null });
    const work = vi.fn().mockResolvedValue({ verified: true, value: 1 });

    await runWithFileAllowance({ ...base, adapter, work });

    expect(adapter.settleFeatureUsage).not.toHaveBeenCalled();
  });

  it('keeps the delivered file when settlement fails', async () => {
    const adapter = build(held);
    adapter.settleFeatureUsage.mockRejectedValue(new Error('auth down'));
    const onSettleError = vi.fn();
    const work = vi.fn().mockResolvedValue({ verified: true, value: 1 });

    await expect(
      runWithFileAllowance({ ...base, adapter, work, onSettleError }),
    ).resolves.toMatchObject({ allowed: true, value: 1 });
    expect(onSettleError).toHaveBeenCalledWith(expect.any(Error), 'CONSUME');
  });

  it('does not run the work when auth cannot be reached', async () => {
    const adapter = build(held);
    adapter.reserveFeatureUsage.mockRejectedValue(new TypeError('fetch failed'));
    const work = vi.fn();

    await expect(runWithFileAllowance({ ...base, adapter, work })).rejects.toThrow(TypeError);
    expect(work).not.toHaveBeenCalled();
  });
});

describe('runWithFileAllowance: lease, reason and a hold taken before', () => {
  const leased = (answer: Partial<Extract<FeatureReservation, { allowed: true }>> = {}) => ({
    ...build({ ...held, leaseSeconds: 60, ...answer }),
    renewFeatureLease: vi.fn().mockResolvedValue({ renewed: true }),
  });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('renews while the work runs, survives a lost beat, and stops with it', async () => {
    const adapter = leased();
    adapter.renewFeatureLease.mockRejectedValueOnce(new Error('auth restarting'));
    const work = vi.fn(async () => {
      await vi.advanceTimersByTimeAsync(41_000);
      return { verified: true, value: 1 };
    });

    await runWithFileAllowance({ ...base, adapter, work });

    const { leaseOwner } = adapter.reserveFeatureUsage.mock.calls[0]?.[0] ?? {};
    expect(leaseOwner).toEqual(expect.any(String));
    expect(adapter.renewFeatureLease.mock.calls).toEqual([
      ['r1', leaseOwner],
      ['r1', leaseOwner],
    ]);
    expect(adapter.settleFeatureUsage).toHaveBeenCalledWith('r1', 'CONSUME', { leaseOwner });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('works with an auth-service that knows no lease', async () => {
    const adapter = { ...leased(), ...build(held) };
    const work = vi.fn().mockResolvedValue({ verified: true, value: 1 });

    await runWithFileAllowance({ ...base, adapter, work });

    expect(vi.getTimerCount()).toBe(0);
    expect(adapter.settleFeatureUsage).toHaveBeenCalledWith('r1', 'CONSUME');
  });

  it('says why a hold comes back when the work did not fail', async () => {
    const adapter = build(held);
    const work = async () => ({ verified: false, value: 1, releaseReason: 'CANCELLED' as const });

    await runWithFileAllowance({ ...base, adapter, work });

    expect(adapter.settleFeatureUsage).toHaveBeenCalledWith('r1', 'RELEASE', {
      reason: 'CANCELLED',
    });
  });

  it.each([
    ['taken', 'hold-9', [['hold-9', 'CONSUME']]],
    ['none, because the user is not metered', null, []],
  ])('reserves nothing under the hold of its caller: %s', async (_name, heldId, settled) => {
    const adapter = build(held);
    const work = vi.fn().mockResolvedValue({ verified: true, value: 1 });

    await runWithFileAllowance({ ...base, adapter, work, heldReservationId: heldId });

    expect(adapter.reserveFeatureUsage).not.toHaveBeenCalled();
    expect(adapter.settleFeatureUsage.mock.calls).toEqual(settled);
  });
});

describe('EntitlementsAdapter.settleFeatureUsage against an auth-service without the reason', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('still gives the hold back', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 400 }))
      .mockResolvedValueOnce(new Response('{"settled":true}', { status: 200 }));
    vi.stubGlobal('fetch', send);
    const adapter = new EntitlementsAdapter({ authServiceUrl: 'http://auth' });

    await expect(
      adapter.settleFeatureUsage('r1', 'RELEASE', { reason: 'HANDED_OVER' }),
    ).resolves.toEqual({ settled: true });
    expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toEqual({
      reservationId: 'r1',
      outcome: 'RELEASE',
    });
  });

  it('asks again without the code when auth-service refuses it, keeping the reason it knew', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 400 }))
      .mockResolvedValueOnce(new Response('{"settled":true}', { status: 200 }));
    vi.stubGlobal('fetch', send);
    const adapter = new EntitlementsAdapter({ authServiceUrl: 'http://auth' });

    await adapter.settleFeatureUsage('r1', 'RELEASE', { reason: 'BUSY', code: 'TIMEOUT' });

    expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({
      reservationId: 'r1',
      outcome: 'RELEASE',
      reason: 'BUSY',
      code: 'TIMEOUT',
    });
    expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toEqual({
      reservationId: 'r1',
      outcome: 'RELEASE',
      reason: 'BUSY',
    });
  });

  it('one that knows leases but not this reason still learns whose run it is', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 400 }))
      .mockResolvedValueOnce(new Response('{"settled":true}', { status: 200 }));
    vi.stubGlobal('fetch', send);
    const adapter = new EntitlementsAdapter({ authServiceUrl: 'http://auth' });

    await adapter.settleFeatureUsage('r1', 'RELEASE', { reason: 'BUSY', leaseOwner: 'run-1' });

    expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toEqual({
      reservationId: 'r1',
      outcome: 'RELEASE',
      leaseOwner: 'run-1',
    });
  });
});
