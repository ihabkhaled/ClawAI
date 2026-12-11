import { describe, expect, it } from 'vitest';

import { OrchestrationStageStatus, StreamEventType } from '@/enums';
import { appendReplayGapStage, createReplayGapDetector } from '@/utilities/replay-gap.utility';

const frame = (sequence?: number) => ({ type: StreamEventType.CONTENT_DELTA, sequence });
const marker = (sequence?: number) => ({ type: StreamEventType.REPLAY_TRUNCATED, sequence });

describe('createReplayGapDetector', () => {
  it('reports a marker that covers frames never received', () => {
    const isGap = createReplayGapDetector();
    expect(isGap(frame(3))).toBe(false);
    expect(isGap(marker(10))).toBe(true);
  });

  it('ignores a marker the reader is already past', () => {
    const isGap = createReplayGapDetector();
    isGap(frame(10));
    expect(isGap(marker(10))).toBe(false);
    expect(isGap(marker(4))).toBe(false);
  });

  it('reports the same loss once', () => {
    const isGap = createReplayGapDetector();
    expect(isGap(marker(10))).toBe(true);
    expect(isGap(marker(10))).toBe(false);
  });

  it('never treats an ordinary frame or one without a sequence as a gap', () => {
    const isGap = createReplayGapDetector();
    expect(isGap(frame(500))).toBe(false);
    expect(isGap(frame())).toBe(false);
    expect(isGap(marker())).toBe(false);
  });
});

describe('appendReplayGapStage', () => {
  it('keeps a single row, last', () => {
    const other = { id: 'a', label: 'A', status: OrchestrationStageStatus.Active };
    const once = appendReplayGapStage([other], 'missed');
    const twice = appendReplayGapStage(once, 'missed');

    expect(twice).toHaveLength(2);
    expect(twice.at(-1)?.status).toBe(OrchestrationStageStatus.Done);
  });
});
