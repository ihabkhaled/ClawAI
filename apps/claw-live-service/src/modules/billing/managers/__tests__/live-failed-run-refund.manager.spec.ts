import { LiveChargeKind } from '../../../../generated/prisma';
import { LiveFailedRunRefundManager } from '../live-failed-run-refund.manager';

const charge = (index: number, seconds: number) => ({
  id: `c${String(index)}`,
  idempotencyKey: `live:s1:${String(index)}`,
  userId: 'u1',
  sessionId: 's1',
  runId: 'run-1',
  policyVersion: 4,
  seconds,
  createdAt: new Date('2026-12-30T01:00:00Z'),
});

describe('LiveFailedRunRefundManager', () => {
  const repository = {
    runDeliveredSummary: vi.fn(),
    findRunSessions: vi.fn(),
    dropPendingSeconds: vi.fn(),
    findFreeCharges: vi.fn(),
    createCharge: vi.fn(),
    giveBackFreeSeconds: vi.fn(),
    transaction: vi.fn((work: (tx: unknown) => Promise<void>) => work({})),
  };
  const manager = new LiveFailedRunRefundManager(repository as never);

  beforeEach(() => {
    vi.clearAllMocks();
    repository.createCharge.mockResolvedValue(undefined);
    repository.runDeliveredSummary.mockResolvedValue(false);
    repository.findRunSessions.mockResolvedValue([{ id: 's1', summary: true }]);
    repository.findFreeCharges.mockResolvedValue([charge(0, 60), charge(1, 53)]);
  });

  it('gives a failed summary its free seconds back, one correction row per charge', async () => {
    await expect(manager.refund('run-1')).resolves.toBe(113);
    expect(repository.dropPendingSeconds).toHaveBeenCalledWith('s1');
    expect(repository.createCharge.mock.calls[0]?.[1]).toMatchObject({
      idempotencyKey: 'refund:live:s1:0',
      kind: LiveChargeKind.CORRECTION,
      seconds: -60,
      microUsd: 0n,
      correctsId: 'c0',
    });
    expect(repository.giveBackFreeSeconds).toHaveBeenCalledWith({}, 'u1', '2026-12', 53);
  });

  it('never gives the same charge back twice', async () => {
    repository.createCharge.mockRejectedValue(
      Object.assign(new Error('dup'), { sqlState: '23505' }),
    );
    await expect(manager.refund('run-1')).resolves.toBe(0);
    expect(repository.giveBackFreeSeconds).not.toHaveBeenCalled();
  });

  it('keeps the charge of a watched run that did deliver summaries', async () => {
    repository.runDeliveredSummary.mockResolvedValue(true);
    repository.findRunSessions.mockResolvedValue([{ id: 's2', summary: false }]);
    await expect(manager.refund('run-1')).resolves.toBe(0);
    expect(repository.dropPendingSeconds).not.toHaveBeenCalled();
  });

  it('refunds a watched run that wrote no summary', async () => {
    repository.findRunSessions.mockResolvedValue([{ id: 's1', summary: false }]);
    await expect(manager.refund('run-1')).resolves.toBe(113);
  });
});
