import { describe, expect, it } from 'vitest';

import {
  VideoProjectErrorCode,
  VideoProjectKind,
  VideoProjectStatus,
  VideoProjectStepKey,
  VideoProjectStepStatus,
} from '@/enums/video-project.enum';
import type { VideoProjectView } from '@/types/video-project.types';
import { toVideoProjectRead } from '@/utilities/video-project-wire.utility';
import {
  canRetryVideoProject,
  formatVideoProjectDuration,
  getVideoProjectErrorKey,
  getVideoProjectProgressPercent,
  resolveVideoProjectErrorCode,
} from '@/utilities/video-project.utility';

const base = (overrides: Partial<VideoProjectView>): VideoProjectView => ({
  id: 'p',
  kind: VideoProjectKind.DRAWN,
  status: VideoProjectStatus.RUNNING,
  steps: [],
  shots: [],
  queuePosition: null,
  price: null,
  errorCode: null,
  final: null,
  ...overrides,
});

describe('video project utility', () => {
  it('counts done and skipped steps and the running share', () => {
    const percent = getVideoProjectProgressPercent(
      base({
        steps: [
          { key: VideoProjectStepKey.STORYBOARD, status: VideoProjectStepStatus.DONE },
          { key: VideoProjectStepKey.MUSIC, status: VideoProjectStepStatus.SKIPPED },
          { key: VideoProjectStepKey.SHOTS, status: VideoProjectStepStatus.RUNNING, percent: 50 },
          { key: VideoProjectStepKey.ASSEMBLE, status: VideoProjectStepStatus.PENDING },
        ],
      }),
    );
    expect(percent).toBe(63);
  });

  it('clamps a wild step percent and is 100 when completed, 0 with no steps', () => {
    expect(
      getVideoProjectProgressPercent(
        base({
          steps: [
            {
              key: VideoProjectStepKey.SHOTS,
              status: VideoProjectStepStatus.RUNNING,
              percent: 900,
            },
          ],
        }),
      ),
    ).toBe(100);
    expect(getVideoProjectProgressPercent(base({ status: VideoProjectStatus.COMPLETED }))).toBe(
      100,
    );
    expect(getVideoProjectProgressPercent(base({}))).toBe(0);
  });

  it('falls back to the unknown error for any unlisted code', () => {
    expect(resolveVideoProjectErrorCode('nope')).toBe(VideoProjectErrorCode.UNKNOWN);
    expect(resolveVideoProjectErrorCode(null)).toBe(VideoProjectErrorCode.UNKNOWN);
    expect(getVideoProjectErrorKey(VideoProjectErrorCode.TIMED_OUT)).toBe(
      'videoProject.errors.timedOut',
    );
  });

  it('allows a retry only when trying again can help', () => {
    const failed = (errorCode: VideoProjectErrorCode | null): VideoProjectView =>
      base({ status: VideoProjectStatus.FAILED, errorCode });
    expect(canRetryVideoProject(failed(VideoProjectErrorCode.VENDOR_FAILED))).toBe(true);
    expect(canRetryVideoProject(failed(null))).toBe(true);
    expect(canRetryVideoProject(failed(VideoProjectErrorCode.NO_CREDIT))).toBe(false);
    expect(canRetryVideoProject(failed(VideoProjectErrorCode.UNSAFE))).toBe(false);
    expect(canRetryVideoProject(base({ status: VideoProjectStatus.CANCELLED }))).toBe(true);
    expect(canRetryVideoProject(base({ status: VideoProjectStatus.RUNNING }))).toBe(false);
  });

  it('formats a duration as minutes and seconds', () => {
    expect(formatVideoProjectDuration(15)).toBe('0:15');
    expect(formatVideoProjectDuration(75)).toBe('1:15');
    expect(formatVideoProjectDuration(-3)).toBe('0:00');
  });
});

describe('toVideoProjectRead notice', () => {
  it('reads a known voice notice and drops an unknown word', () => {
    const read = (notice?: string) => toVideoProjectRead({ id: 'v', notice }).view.notice;
    expect(read('voiceNotInFreeVideo')).toBe('voiceNotInFreeVideo');
    expect(read('voiceNotMade')).toBe('voiceNotMade');
    expect(read('something')).toBeUndefined();
    expect(read()).toBeUndefined();
  });
});
