import {
  VIDEO_OBSERVATION_STORED_MAX_CHARS,
  VIDEO_OBSERVATIONS_STORED_MAX_FRAMES,
} from '../../constants/attachment-awareness.constants';
import { VideoFrameDelivery } from '../../../../common/enums/video-frame-delivery.enum';
import type { VideoFrameSet } from '../../types/video-delivery.types';
import {
  rememberedVideoObservations,
  storableVideoObservations,
  videoObservationsPart,
} from '../video-observation-memory.utility';

const set = (fileId: string, count: number, text = 'a courtroom'): VideoFrameSet => ({
  fileId,
  filename: `${fileId}.mp4`,
  timestampsMs: [],
  frameDelivery: VideoFrameDelivery.HELPER_OBSERVATIONS,
  frames: [],
  observations: Array.from({ length: count }, (_value, index) => ({
    timestampMs: index * 1000,
    helperProvider: 'GEMINI',
    helperModel: 'gemini-2.5-flash',
    text,
  })),
});

describe('storableVideoObservations', () => {
  it('keeps at most the frame cap across videos, each text cut to the char cap', () => {
    const stored = storableVideoObservations([
      set('a', 8, 'y'.repeat(VIDEO_OBSERVATION_STORED_MAX_CHARS + 50)),
      set('b', 8),
      set('c', 3),
    ]);
    expect(stored.map((video) => [video.fileId, video.frames.length])).toEqual([
      ['a', 8],
      ['b', VIDEO_OBSERVATIONS_STORED_MAX_FRAMES - 8],
    ]);
    expect(stored[0]?.frames[0]?.text).toHaveLength(VIDEO_OBSERVATION_STORED_MAX_CHARS);
    expect(stored[0]?.frames[0]).not.toHaveProperty('helperModel');
  });

  it('stores nothing for native frames, and omits the response field', () => {
    expect(videoObservationsPart([set('native', 0)])).toEqual({});
    expect(videoObservationsPart(undefined)).toEqual({});
  });
});

describe('rememberedVideoObservations', () => {
  const saved = (fileId: string, text: string) => ({
    videoObservations: [{ fileId, frames: [{ timestampMs: 5000, text }] }],
  });

  it('lets the newest answer win and ignores user rows and junk', () => {
    const remembered = rememberedVideoObservations([
      { role: 'ASSISTANT', metadata: saved('v', 'old') },
      { role: 'USER', metadata: saved('forged', 'typed by a user row') },
      { role: 'ASSISTANT', metadata: saved('v', 'new') },
      { role: 'ASSISTANT', metadata: { videoObservations: [{ fileId: 7 }, null, 'x'] } },
      { role: 'ASSISTANT', metadata: null },
    ]);
    expect([...remembered.keys()]).toEqual(['v']);
    expect(remembered.get('v')).toEqual([{ timestampMs: 5000, text: 'new' }]);
  });
});

describe('a frame text cut in the middle of an emoji', () => {
  it('drops the half character, so Postgres can save the answer', () => {
    const whole = 'y'.repeat(VIDEO_OBSERVATION_STORED_MAX_CHARS - 1);

    const stored = storableVideoObservations([set('a', 1, `${whole}\u{1F600} tail`)]);

    expect(stored[0]?.frames[0]?.text).toBe(whole);
  });
});
