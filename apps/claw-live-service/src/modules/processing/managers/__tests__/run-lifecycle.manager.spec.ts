import { EventPattern } from '@claw/shared-types';

import { LiveRunEndReason } from '../../../../common/enums/live-run-end-reason.enum';
import { LiveRunFailureCode } from '../../../../common/enums/live-run-failure-code.enum';
import { LiveStatusCode } from '../../../../common/enums/live-status-code.enum';
import { LiveMode, LiveRunStatus, LiveSourceKind } from '../../../../generated/prisma';
import { RunLifecycleManager } from '../run-lifecycle.manager';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const context = {
  lease: { runId: 'run-1', generation: 4 },
  streamId: 'st1',
  mode: LiveMode.AUDIO,
  sourceKind: LiveSourceKind.FIXTURE,
  sourceUrl: 'fixture:live-demo',
  declaredHost: null,
  startedAt: new Date('2026-11-22T10:00:00Z'),
};

describe('RunLifecycleManager', () => {
  const tx = {
    liveProcessingRun: {
      update: vi.fn().mockResolvedValue({ id: 'run-1' }),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },
  };
  const prisma = {
    liveProviderCost: { aggregate: vi.fn().mockResolvedValue({ _sum: { costMicroUsd: 1234n } }) },
    liveViewerSession: { findMany: vi.fn().mockResolvedValue([{ userId: 'a' }, { userId: 'b' }]) },
  };
  const writer = {
    commit: vi.fn((_lease: unknown, fn: (client: unknown) => Promise<unknown>) =>
      fn(prismaDouble(tx)),
    ),
  };
  const events = { emit: vi.fn() };
  const rabbit = { publish: vi.fn() };
  const refunds = { refund: vi.fn().mockResolvedValue(0) };
  const manager = new RunLifecycleManager(
    prismaDouble(prisma),
    writer as never,
    events as never,
    rabbit as never,
    refunds as never,
  );

  beforeEach(() => vi.clearAllMocks());

  it('activates only a PENDING run', async () => {
    await manager.activate(context);
    expect(tx.liveProcessingRun.updateMany).toHaveBeenCalledWith({
      where: { id: 'run-1', status: LiveRunStatus.PENDING },
      data: { status: LiveRunStatus.ACTIVE },
    });
  });

  it('sets DELAYED and publishes the status event', async () => {
    await manager.setStatus(context, LiveRunStatus.DELAYED, LiveStatusCode.DELAYED);
    expect(tx.liveProcessingRun.update).toHaveBeenCalledWith({
      where: { id: 'run-1' },
      data: { status: LiveRunStatus.DELAYED },
    });
    expect(events.emit.mock.calls[0]?.[0][0]).toMatchObject({ type: 'status', status: 'DELAYED' });
  });

  it('stops a run: clears activeKey + lease, announces live.run_ended with totals only', async () => {
    await manager.finish(context, LiveRunStatus.STOPPED, LiveRunEndReason.NO_VIEWERS, 125_400);
    expect(tx.liveProcessingRun.update.mock.calls[0]?.[0].data).toMatchObject({
      status: 'STOPPED',
      activeKey: null,
      leaseOwner: null,
      failureCode: null,
    });
    expect(events.emit).not.toHaveBeenCalled();
    const [pattern, payload] = rabbit.publish.mock.calls[0] ?? [];
    expect(pattern).toBe(EventPattern.LIVE_RUN_ENDED);
    expect(payload).toMatchObject({
      runId: 'run-1',
      sourceId: 'st1',
      reason: 'NO_VIEWERS',
      analysedSeconds: 125,
      providerCostMicroUsd: 1234,
      viewerCount: 2,
      startedAt: '2026-11-22T10:00:00.000Z',
    });
    expect(Object.keys(payload)).not.toContain('sourceUrl');
  });

  it('ENDED publishes the ENDED status; FAILED stores the reason; a broker outage is swallowed', async () => {
    rabbit.publish.mockRejectedValueOnce(new Error('broker down'));
    await expect(
      manager.finish(context, LiveRunStatus.ENDED, LiveRunEndReason.SOURCE_ENDED, 0),
    ).resolves.toBeUndefined();
    expect(events.emit.mock.calls[0]?.[0][0].status).toBe('ENDED');
    await manager.finish(context, LiveRunStatus.FAILED, LiveRunEndReason.FAILED, 0);
    expect(tx.liveProcessingRun.update.mock.calls[1]?.[0].data.failureCode).toBe('FAILED');
  });

  it('FAILED stores why and tells every viewer at once, with the code and nothing else', async () => {
    await manager.finish(
      context,
      LiveRunStatus.FAILED,
      LiveRunEndReason.FAILED,
      0,
      LiveRunFailureCode.RECORDING_TOO_LARGE,
    );
    expect(tx.liveProcessingRun.update.mock.calls[0]?.[0].data.failureCode).toBe(
      'LIVE_RECORDED_TOO_LARGE',
    );
    expect(events.emit.mock.calls[0]?.[0][0]).toMatchObject({
      type: 'status',
      status: 'FAILED',
      data: { failureCode: 'LIVE_RECORDED_TOO_LARGE' },
    });
    expect(rabbit.publish.mock.calls[0]?.[1]).toMatchObject({ reason: 'FAILED' });
  });

  it('abandons a run that never got a worker: FAILED, reason stored, key and lease freed', async () => {
    tx.liveProcessingRun.findUnique.mockResolvedValueOnce({
      status: LiveRunStatus.PENDING,
      streamId: 'st1',
      startedAt: context.startedAt,
      processedMediaSeconds: 90,
    });
    await manager.abandon({ id: 'run-1', generation: 4 }, LiveRunFailureCode.FAILED);
    expect(writer.commit.mock.calls[0]?.[0]).toEqual({ runId: 'run-1', generation: 4 });
    expect(tx.liveProcessingRun.update.mock.calls[0]?.[0].data).toMatchObject({
      status: LiveRunStatus.FAILED,
      activeKey: null,
      leaseOwner: null,
      failureCode: LiveRunFailureCode.FAILED,
    });
    expect(events.emit.mock.calls[0]?.[0][0]).toMatchObject({
      status: LiveStatusCode.FAILED,
      data: { failureCode: LiveRunFailureCode.FAILED },
    });
    expect(rabbit.publish.mock.calls[0]?.[1]).toMatchObject({
      reason: LiveRunEndReason.FAILED,
      sourceId: 'st1',
      analysedSeconds: 90,
    });
  });

  it('closes an abandoned run that was already stopping as STOPPED, not FAILED', async () => {
    tx.liveProcessingRun.findUnique.mockResolvedValueOnce({
      status: LiveRunStatus.STOPPING,
      streamId: 'st1',
      startedAt: context.startedAt,
      processedMediaSeconds: 0,
    });
    await manager.abandon({ id: 'run-1', generation: 5 }, LiveRunFailureCode.FAILED);
    expect(tx.liveProcessingRun.update.mock.calls[0]?.[0].data).toMatchObject({
      status: LiveRunStatus.STOPPED,
      failureCode: null,
    });
    expect(rabbit.publish.mock.calls[0]?.[1]).toMatchObject({
      reason: LiveRunEndReason.NO_VIEWERS,
    });
  });

  it('writes nothing for a run that vanished before it could be abandoned', async () => {
    tx.liveProcessingRun.findUnique.mockResolvedValueOnce(null);
    await manager.abandon({ id: 'run-1', generation: 5 }, LiveRunFailureCode.FAILED);
    expect(tx.liveProcessingRun.update).not.toHaveBeenCalled();
    expect(rabbit.publish).not.toHaveBeenCalled();
  });

  it('gives the viewers of a FAILED run their free seconds back, and only then', async () => {
    await manager.finish(context, LiveRunStatus.ENDED, LiveRunEndReason.SOURCE_ENDED, 1000);
    expect(refunds.refund).not.toHaveBeenCalled();
    await manager.finish(context, LiveRunStatus.FAILED, LiveRunEndReason.FAILED, 1000);
    expect(refunds.refund).toHaveBeenCalledWith('run-1');
  });
});
