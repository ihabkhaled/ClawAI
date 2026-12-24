import { VideoShotKind, VideoShotStatus } from '../../../../generated/prisma';
import {
  chargedRequestIds,
  isReusedRow,
  shotMoneyRequestId,
  shotRequestId,
} from '../video-project-units.utility';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'a',
    kind: VideoShotKind.FILMED,
    status: VideoShotStatus.SETTLED,
    rung: 0,
    remakes: 0,
    vendorCalledAt: new Date(),
    outputFileId: 'f',
    ...overrides,
  } as never;
}

describe('refund math: which holds a video paid for', () => {
  it('names the request id of every settled, bought clip by its shot, rung and try', () => {
    const shots = [row({ id: 'a' }), row({ id: 'b', rung: 1, remakes: 2 })];
    expect(chargedRequestIds(shots)).toEqual(['video-shot:a:0:0', 'video-shot:b:1:2']);
  });

  it('leaves out reused rows (paid by an earlier project), unsettled rows, drawn rows and audio', () => {
    const shots = [
      row({ id: 'reused', vendorCalledAt: null }),
      row({ id: 'failed', status: VideoShotStatus.FAILED }),
      row({ id: 'stored', status: VideoShotStatus.STORED }),
      row({ id: 'drawn', kind: VideoShotKind.DRAWN }),
      row({ id: 'voice', kind: VideoShotKind.VOICE }),
    ];
    expect(chargedRequestIds(shots)).toEqual([]);
  });

  it('recognises a reused row only when it was finished without a vendor call and has a file', () => {
    expect(isReusedRow(row({ vendorCalledAt: null }))).toBe(true);
    expect(isReusedRow(row({ vendorCalledAt: null, outputFileId: null }))).toBe(false);
    expect(isReusedRow(row())).toBe(false);
  });

  it('keeps the request id stable across calls so a restart never pays a shot twice', () => {
    const shot = { id: 'x', rung: 1, remakes: 1 };
    expect(shotRequestId(shot)).toBe(shotRequestId({ ...shot }));
    expect(shotMoneyRequestId(shot)).toBe('video-shot:x:1:1');
  });
});
