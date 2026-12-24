import { VideoShotKind, VideoShotStatus } from '../../../../generated/prisma';
import { VideoProjectFinisherManager } from '../video-project-finisher.manager';
import { filmedRow, FIXED_NOW, inMemoryStore, runContext } from './support/in-memory-shot-store';

function build(rows = [filmedRow({ status: VideoShotStatus.SETTLED, vendorCalledAt: FIXED_NOW })]) {
  const memory = inMemoryStore(rows);
  const store = {
    ...memory.store,
    finish: vi.fn(async () => true),
    recordRefund: vi.fn(async () => undefined),
  };
  const money = {
    refundHolds: vi.fn(async () => ({ pending: false, refundedMicroUsd: 90_000 })),
  };
  const booker = { book: vi.fn(async () => undefined) };
  const finisher = new VideoProjectFinisherManager(
    store as never,
    money as never,
    () => FIXED_NOW,
    booker as never,
  );
  return { finisher, store, money, booker, rows, platformCosts: memory.platformCosts };
}

describe('VideoProjectFinisherManager', () => {
  it('refunds exactly the holds of the clips this project bought, once, and closes the project FAILED', async () => {
    const { finisher, store, money, rows } = build();
    const ctx = runContext(rows);
    await finisher.noVideo(ctx, 'ASSEMBLE_FAILED');
    expect(money.refundHolds).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', requestIds: ['video-shot:row-1:0:0'] }),
    );
    expect(store.recordRefund).toHaveBeenCalledWith('p1', 90_000, expect.any(String));
    expect(store.finish).toHaveBeenCalledWith(
      'p1',
      'w1',
      FIXED_NOW,
      expect.objectContaining({ status: 'FAILED', errorCode: 'ASSEMBLE_FAILED' }),
    );
  });

  it('does not close the project while a hold is still open: it throws so the next tick asks again', async () => {
    const { finisher, store, money, rows } = build();
    money.refundHolds.mockResolvedValueOnce({ pending: true, refundedMicroUsd: 0 });
    await expect(finisher.noVideo(runContext(rows), 'CRASHED')).rejects.toThrow();
    expect(store.finish).not.toHaveBeenCalled();
    expect(store.recordRefund).not.toHaveBeenCalled();
  });

  it('refunds nothing for a free (platform paid) video', async () => {
    const { finisher, store, money, rows } = build();
    const ctx = runContext(rows);
    const project = await ctx.project();
    (project as unknown as { payer: string }).payer = 'PLAN_FREE_COUNT';
    await finisher.noVideo({ ...ctx, project: async () => project } as never, 'CRASHED');
    expect(money.refundHolds).not.toHaveBeenCalled();
    expect(store.finish).toHaveBeenCalledTimes(1);
  });

  it('on Stop books the stored clips, drops rows that never started and keeps the money of finished clips', async () => {
    const rows = [
      filmedRow({ id: 'a', status: VideoShotStatus.STORED, outputFileId: 'f' }),
      filmedRow({ id: 'b', sceneId: 's2', status: VideoShotStatus.PENDING }),
      filmedRow({
        id: 'c',
        sceneId: 's3',
        status: VideoShotStatus.SETTLED,
        kind: VideoShotKind.FILMED,
      }),
    ];
    const { finisher, store, booker, money } = build(rows);
    await finisher.stop(runContext(rows));
    expect(booker.book).toHaveBeenCalledTimes(1);
    expect(store.skip).toHaveBeenCalledWith('b', 'STOPPED');
    expect(money.refundHolds).not.toHaveBeenCalled();
    expect(store.finish).toHaveBeenCalledWith(
      'p1',
      'w1',
      FIXED_NOW,
      expect.objectContaining({ status: 'STOPPED' }),
    );
  });
});
