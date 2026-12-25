import { describe, expect, it } from 'vitest';

import {
  VideoProjectActionFailure,
  VideoProjectErrorCode,
  VideoProjectKind,
  VideoProjectStatus,
  VideoProjectStepKey,
  VideoProjectStepStatus,
} from '@/enums/video-project.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type { VideoProjectWire } from '@/types/video-project-api.types';

import {
  getVideoProjectPollDelay,
  isTerminalVideoProjectStatus,
  readVideoProjectActionFailure,
  toVideoProjectRead,
} from '../video-project-wire.utility';

const wire = (overrides: Partial<VideoProjectWire> = {}): VideoProjectWire => ({
  id: 'vp-1',
  status: 'DRAFT',
  kind: 'FILMED',
  ...overrides,
});

describe('toVideoProjectRead', () => {
  it('reads a draft with its price as "ready to start"', () => {
    const { view } = toVideoProjectRead(wire({ price: { micros: 1_500_000, isEstimate: true } }));
    expect(view.status).toBe(VideoProjectStatus.AWAITING_START);
    expect(view.kind).toBe(VideoProjectKind.FILMED);
    expect(view.price).toEqual({ micros: 1_500_000, isEstimate: true });
  });

  it('reads a zero price as "included in the plan", never as $0.00', () => {
    expect(toVideoProjectRead(wire({ price: { micros: 0 } })).view.price).toBeNull();
  });

  it('reads server words in any letter case and punctuation', () => {
    expect(toVideoProjectRead(wire({ status: 'queued' })).view.status).toBe(
      VideoProjectStatus.QUEUED,
    );
    expect(toVideoProjectRead(wire({ status: 'STOPPED' })).view.status).toBe(
      VideoProjectStatus.CANCELLED,
    );
    expect(toVideoProjectRead(wire({ kind: 'motion' })).view.kind).toBe(VideoProjectKind.DRAWN);
  });

  it('never invents a running state from a word it does not know', () => {
    const { view } = toVideoProjectRead(wire({ status: 'warping', errorCode: 'x-secret' }));
    expect(view.status).toBe(VideoProjectStatus.FAILED);
    expect(view.errorCode).toBe(VideoProjectErrorCode.UNKNOWN);
  });

  it('keeps an error word only on a failed project, and maps it', () => {
    expect(
      toVideoProjectRead(wire({ status: 'FAILED', errorCode: 'NO_CREDIT' })).view.errorCode,
    ).toBe(VideoProjectErrorCode.NO_CREDIT);
    expect(
      toVideoProjectRead(wire({ status: 'RUNNING', errorCode: 'NO_CREDIT' })).view.errorCode,
    ).toBeNull();
  });

  it('drops steps and shots it cannot name and clamps a step percent', () => {
    const { view } = toVideoProjectRead(
      wire({
        status: 'RUNNING',
        steps: [
          { key: 'STORYBOARD', status: 'DONE' },
          { key: 'DELIVER', status: 'PENDING' },
          { key: 'SHOTS', status: 'RUNNING', percent: 250 },
        ],
        shots: [
          { id: 's1', status: 'SETTLED', sourceHeight: 720, canRetry: false },
          { status: 'PENDING' },
          { id: 's2', status: 'FAILED', canRetry: true, drawnInstead: true },
        ],
      }),
    );
    expect(view.steps).toEqual([
      { key: VideoProjectStepKey.STORYBOARD, status: VideoProjectStepStatus.DONE },
      { key: VideoProjectStepKey.SHOTS, status: VideoProjectStepStatus.RUNNING, percent: 100 },
    ]);
    expect(view.shots.map((shot) => shot.id)).toEqual(['s1', 's2']);
    expect(view.shots[0]?.status).toBe(VideoProjectStepStatus.DONE);
    expect(view.shots[1]).toMatchObject({ canRetry: true, drawnInstead: true });
  });

  it('shows a refund only when something came back', () => {
    expect(toVideoProjectRead(wire({ refund: { micros: 0 } })).view.refund).toBeNull();
    expect(
      toVideoProjectRead(wire({ refund: { micros: 700_000, placeGivenBack: false } })).view.refund,
    ).toEqual({ micros: 700_000, placeGivenBack: false });
    expect(
      toVideoProjectRead(wire({ refund: { micros: 0, placeGivenBack: true } })).view.refund,
    ).toEqual({ micros: 0, placeGivenBack: true });
  });

  it('names the video by its file-service file, only for a finished project', () => {
    const running = toVideoProjectRead(wire({ status: 'running', videoFileId: 'file-9' }));
    expect(running.videoPath).toBeUndefined();
    const done = toVideoProjectRead(
      wire({ status: 'completed', videoFileId: 'file-9', final: { height: 720, seconds: 15 } }),
    );
    expect(done.videoPath).toBe('/api/v1/files/download/file-9');
    expect(done.view.final).toEqual({ height: 720, seconds: 15 });
    const noFile = toVideoProjectRead(wire({ status: 'completed', videoFileId: null }));
    expect(noFile.videoPath).toBeUndefined();
  });

  it('gives a captions path only with a language, and not when the server says there are none', () => {
    const noLanguage = toVideoProjectRead(wire({ status: 'completed', videoFileId: 'f' }));
    expect(noLanguage.captionsPath).toBeUndefined();
    const withCaptions = toVideoProjectRead(
      wire({ status: 'completed', videoFileId: 'f', captionsLanguage: 'ar', hasCaptions: true }),
    );
    expect(withCaptions.captionsPath).toBe('/api/v1/video-projects/vp-1/captions');
    const none = toVideoProjectRead(
      wire({ status: 'completed', videoFileId: 'f', captionsLanguage: 'ar', hasCaptions: false }),
    );
    expect(none.captionsPath).toBeUndefined();
  });

  it('reads a queue place only when it is a positive number', () => {
    expect(toVideoProjectRead(wire({ queuePosition: 3 })).view.queuePosition).toBe(3);
    expect(toVideoProjectRead(wire({ queuePosition: 0 })).view.queuePosition).toBeNull();
    expect(toVideoProjectRead(wire({ queuePosition: null })).view.queuePosition).toBeNull();
  });

  it('survives a nearly empty answer', () => {
    const { view } = toVideoProjectRead({ id: 'x' });
    expect(view.steps).toEqual([]);
    expect(view.shots).toEqual([]);
    expect(view.price).toBeNull();
  });
});

describe('getVideoProjectPollDelay', () => {
  const base = { polls: 0, hasReadFailed: false, intervalMs: 3000, maxPolls: 10 };

  it('polls only while queued or running', () => {
    expect(getVideoProjectPollDelay({ ...base, status: VideoProjectStatus.QUEUED })).toBe(3000);
    expect(getVideoProjectPollDelay({ ...base, status: VideoProjectStatus.RUNNING })).toBe(3000);
    for (const status of [
      VideoProjectStatus.AWAITING_START,
      VideoProjectStatus.COMPLETED,
      VideoProjectStatus.FAILED,
      VideoProjectStatus.CANCELLED,
      undefined,
    ]) {
      expect(getVideoProjectPollDelay({ ...base, status })).toBe(false);
    }
  });

  it('stops after a failed read and at the cap, so it never polls forever', () => {
    expect(
      getVideoProjectPollDelay({
        ...base,
        status: VideoProjectStatus.RUNNING,
        hasReadFailed: true,
      }),
    ).toBe(false);
    expect(
      getVideoProjectPollDelay({ ...base, status: VideoProjectStatus.RUNNING, polls: 10 }),
    ).toBe(false);
    expect(
      getVideoProjectPollDelay({ ...base, status: VideoProjectStatus.RUNNING, polls: 9 }),
    ).toBe(3000);
  });
});

describe('isTerminalVideoProjectStatus', () => {
  it('is true for the three ends only', () => {
    expect(isTerminalVideoProjectStatus(VideoProjectStatus.COMPLETED)).toBe(true);
    expect(isTerminalVideoProjectStatus(VideoProjectStatus.FAILED)).toBe(true);
    expect(isTerminalVideoProjectStatus(VideoProjectStatus.CANCELLED)).toBe(true);
    expect(isTerminalVideoProjectStatus(VideoProjectStatus.QUEUED)).toBe(false);
    expect(isTerminalVideoProjectStatus(VideoProjectStatus.AWAITING_START)).toBe(false);
  });
});

describe('readVideoProjectActionFailure', () => {
  // What `apiClient` really throws: the server's `code` is on the error itself.
  const refused = (code?: string): ApiClientError =>
    new ApiClientError({ message: 'refused', status: 409, code });

  it('gives the three Start refusals their own reason', () => {
    expect(readVideoProjectActionFailure(refused('VIDEO_QUOTE_EXPIRED'))).toBe(
      VideoProjectActionFailure.QUOTE_EXPIRED,
    );
    expect(readVideoProjectActionFailure(refused('VIDEO_NO_CREDIT'))).toBe(
      VideoProjectActionFailure.NO_CREDIT,
    );
    expect(readVideoProjectActionFailure(refused('VIDEO_ALREADY_RUNNING'))).toBe(
      VideoProjectActionFailure.ALREADY_RUNNING,
    );
  });

  it('is generic for any other code, a missing code or an error that is not an HTTP answer', () => {
    expect(readVideoProjectActionFailure(refused('VIDEO_NOT_ON_PLAN'))).toBe(
      VideoProjectActionFailure.GENERIC,
    );
    expect(readVideoProjectActionFailure(refused())).toBe(VideoProjectActionFailure.GENERIC);
    expect(readVideoProjectActionFailure(new Error('network'))).toBe(
      VideoProjectActionFailure.GENERIC,
    );
    expect(readVideoProjectActionFailure(undefined)).toBe(VideoProjectActionFailure.GENERIC);
  });
});
