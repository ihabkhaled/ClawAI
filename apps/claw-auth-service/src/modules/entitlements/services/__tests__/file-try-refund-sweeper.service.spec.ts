import { describe, expect, it, vi } from 'vitest';

import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { FileTryRefundSweeperService } from '../file-try-refund-sweeper.service';

const hold = (id: string, requestId: string, attempts = 0) => ({
  id,
  userId: 'u1',
  requestId,
  tryRefundAttempts: attempts,
});

function build(answers: Array<{ state: string } | Error>, pending = [hold('h1', 'file:m1:0:0')]) {
  const usage = {
    findPendingTryRefunds: vi.fn().mockResolvedValue(pending),
    countTryRefundAttempt: vi.fn().mockResolvedValue(undefined),
    setTryRefundState: vi.fn().mockResolvedValue(undefined),
  };
  const refunds = {
    refundTurn: vi.fn(async () => {
      const next = answers.shift();
      if (next instanceof Error) throw next;
      return next ?? { state: 'NOT_OWED' };
    }),
  };
  const redis = {
    acquireLock: vi.fn().mockResolvedValue(true),
    releaseLock: vi.fn().mockResolvedValue(true),
  };
  const service = new FileTryRefundSweeperService(
    redis as never,
    usage as never,
    refunds as never,
    createDefaultSettingsReader(),
  );
  return { service, usage, refunds, redis };
}

describe('FileTryRefundSweeperService', () => {
  it('finishes the refund of a turn nobody asked about, as a settled call', async () => {
    const { service, refunds } = build([{ state: 'REFUNDED' }]);

    await expect(service.refundPending()).resolves.toBe(1);

    expect(refunds.refundTurn).toHaveBeenCalledWith(
      'u1',
      { userMessageId: 'm1', regenerateCounter: 0 },
      { settled: true },
    );
  });

  it('asks once for a turn with two slots', async () => {
    const { service, refunds } = build(
      [{ state: 'REFUNDED' }],
      [hold('h1', 'file:m1:0:0'), hold('h2', 'file:m1:1:0')],
    );

    await service.refundPending();

    expect(refunds.refundTurn).toHaveBeenCalledTimes(1);
  });

  it('counts an attempt when the refund must wait, and again when it fails, never failing the pass', async () => {
    const waiting = build([{ state: 'PENDING' }]);
    await expect(waiting.service.refundPending()).resolves.toBe(0);
    expect(waiting.usage.countTryRefundAttempt).toHaveBeenCalledWith(['h1']);

    const failing = build([new Error('database away')]);
    await expect(failing.service.refundPending()).resolves.toBe(0);
    expect(failing.usage.countTryRefundAttempt).toHaveBeenCalledWith(['h1']);
  });

  it('closes a request id that is not the slot of a chat turn, so it never crowds the pass', async () => {
    const { service, refunds, usage } = build([], [hold('h1', 'file:gen-1:retry:2')]);

    await service.refundPending();

    expect(refunds.refundTurn).not.toHaveBeenCalled();
    expect(usage.setTryRefundState).toHaveBeenCalledWith(['h1'], 'NOT_OWED');
  });

  it('does nothing when another replica holds the lock', async () => {
    const { service, usage, redis } = build([]);
    redis.acquireLock.mockResolvedValue(false);

    await service.sweep();

    expect(usage.findPendingTryRefunds).not.toHaveBeenCalled();
    expect(redis.releaseLock).not.toHaveBeenCalled();
  });

  it('frees its lock even when the pass throws', async () => {
    const { service, usage, redis } = build([]);
    usage.findPendingTryRefunds.mockRejectedValue(new Error('away'));

    await expect(service.sweep()).resolves.toBeUndefined();

    expect(redis.releaseLock).toHaveBeenCalled();
  });

  it('asks for the slots released before the grace time and under the attempt limit', async () => {
    const { service, usage } = build([]);

    await service.refundPending();

    const args = usage.findPendingTryRefunds.mock.calls[0]?.[0];
    expect(args).toMatchObject({ maxAttempts: 40, limit: 50 });
    expect(Date.now() - args.releasedBefore.getTime()).toBeGreaterThanOrEqual(19_000);
  });
});
