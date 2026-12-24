import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../../common/errors';
import { VideoFailureCode } from '../../../../common/enums';
import type { FilmShotRequest } from '../../types/video-ports.types';
import { VideoShotSeamAdapter } from '../video-shot-seam.adapter';

const SETTLEMENT = { reservationId: 'res-1' };
const RESULT = { fileId: 'f1', sizeBytes: 9_000, durationSeconds: 4.5, settlement: SETTLEMENT };

function request(overrides: Partial<FilmShotRequest> = {}): FilmShotRequest {
  return {
    userId: 'u1',
    projectId: 'p1',
    shotId: 'row-1',
    requestId: 'row-1:0:0',
    provider: 'VIDEO_GROK',
    model: 'm',
    height: 720,
    seconds: 5,
    shape: '16:9',
    prompt: 'a fox',
    referenceFileIds: [],
    sound: false,
    resumeOperationId: null,
    heldSince: null,
    onHold: vi.fn(async () => undefined),
    onOperation: vi.fn(async () => undefined),
    isCancelled: vi.fn(async () => false),
    ...overrides,
  };
}

function build() {
  const shots = {
    checkShot: vi.fn(() => null),
    runShot: vi.fn(
      async (
        _request: Record<string, unknown>,
        _hooks: { onOperation: (id: string) => Promise<void> },
      ) => RESULT,
    ),
    settleShot: vi.fn(async () => undefined),
    finalizeHoldById: vi.fn(async () => undefined),
    releaseHoldById: vi.fn(async () => undefined),
  };
  return { shots, adapter: new VideoShotSeamAdapter(shots as never) };
}

describe('VideoShotSeamAdapter', () => {
  it('uses the request id as the seam shot id and answers the stored clip', async () => {
    const { adapter, shots } = build();
    const outcome = await adapter.filmShot(request());
    expect(shots.runShot).toHaveBeenCalledWith(
      expect.objectContaining({ shotId: 'row-1:0:0', durationSeconds: 5 }),
      expect.anything(),
    );
    expect(outcome).toMatchObject({ kind: 'STORED', fileId: 'f1', bytes: 9_000, ms: 4_500 });
  });

  it('sends heldSince only together with a resume', async () => {
    const { adapter, shots } = build();
    await adapter.filmShot(request({ heldSince: 123 }));
    expect(shots.runShot.mock.calls[0]?.[0]).not.toHaveProperty('heldSince');
    await adapter.filmShot(request({ resumeOperationId: 'op-1', heldSince: 123 }));
    expect(shots.runShot.mock.calls[1]?.[0]).toMatchObject({
      resumeOperationId: 'op-1',
      heldSince: 123,
    });
  });

  it('settles an open settlement once, and finalizes a lost one on the asked seconds, never releasing it', async () => {
    const { adapter, shots } = build();
    await adapter.filmShot(request());
    await adapter.settle({ requestId: 'row-1:0:0', reservationId: 'res-1', seconds: 5 });
    expect(shots.settleShot).toHaveBeenCalledWith(SETTLEMENT);
    // The settlement is gone (a restart): the vendor did the work, so the hold is finalized.
    await adapter.settle({ requestId: 'row-2:0:0', reservationId: 'res-2', seconds: 7 });
    expect(shots.finalizeHoldById).toHaveBeenCalledWith('res-2', 7);
    expect(shots.releaseHoldById).not.toHaveBeenCalled();
  });

  it('does nothing for a lost settlement that never got a hold', async () => {
    const { adapter, shots } = build();
    await adapter.settle({ requestId: 'row-3:0:0', reservationId: null, seconds: 5 });
    expect(shots.finalizeHoldById).not.toHaveBeenCalled();
    expect(shots.settleShot).not.toHaveBeenCalled();
  });

  it('turns a refusal before the vendor into a REFUSED outcome', async () => {
    const { adapter, shots } = build();
    shots.checkShot.mockReturnValueOnce({
      code: 'VIDEO_SHAPE_NOT_SUPPORTED',
      message: 'no',
    } as never);
    expect(await adapter.filmShot(request())).toEqual({
      kind: 'REFUSED',
      reason: 'VIDEO_SHAPE_NOT_SUPPORTED',
    });
    expect(shots.runShot).not.toHaveBeenCalled();
  });

  it('maps a vendor "no" and an empty wallet to REFUSED (next vendor), anything else to FAILED', async () => {
    const { adapter, shots } = build();
    shots.runShot.mockRejectedValueOnce(
      new BusinessException(
        'x',
        VideoFailureCode.CONTENT_REJECTED,
        HttpStatus.UNPROCESSABLE_ENTITY,
      ),
    );
    expect(await adapter.filmShot(request())).toMatchObject({ kind: 'REFUSED' });
    shots.runShot.mockRejectedValueOnce(
      new BusinessException('x', 'SOMETHING', HttpStatus.PAYMENT_REQUIRED),
    );
    expect(await adapter.filmShot(request())).toMatchObject({ kind: 'REFUSED' });
    shots.runShot.mockRejectedValueOnce(
      new BusinessException('x', 'SOMETHING', HttpStatus.BAD_GATEWAY),
    );
    expect(await adapter.filmShot(request())).toMatchObject({
      kind: 'FAILED',
      vendorMayHaveBilled: false,
    });
  });

  it('says a failure may have been billed once the vendor job id was seen', async () => {
    const { adapter, shots } = build();
    shots.runShot.mockImplementationOnce(async (_request, hooks) => {
      await hooks.onOperation('op-1');
      throw new Error('boom');
    });
    expect(await adapter.filmShot(request())).toMatchObject({
      kind: 'FAILED',
      reason: 'UNEXPECTED',
      vendorMayHaveBilled: true,
    });
  });
});
