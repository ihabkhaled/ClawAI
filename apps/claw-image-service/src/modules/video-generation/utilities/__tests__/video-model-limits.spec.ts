import { VIDEO_PROVIDER_GEMINI, VIDEO_PROVIDER_GROK } from '../../../../common/constants';
import {
  defaultVideoHeight,
  offeredVideoLimits,
  videoModelRule,
  videoShotRefusal,
} from '../video-model-limits.utility';

const CAPS = { maxSeconds: 60, maxHeight: 1080, shapes: ['16:9', '9:16', '1:1'] };

describe('videoModelRule', () => {
  it('knows Omni and the three Grok families, and gives an unlisted Grok id the classic limits', () => {
    expect(videoModelRule(VIDEO_PROVIDER_GEMINI, 'models/gemini-omni-1.2-flash')).toMatchObject({
      minSeconds: 3,
      maxSeconds: 15,
      heights: [360, 720, 1080, 2160],
    });
    expect(videoModelRule(VIDEO_PROVIDER_GROK, 'grok-imagine-video-1.5-lite')?.heights).toEqual([
      480, 720, 1080,
    ]);
    expect(videoModelRule(VIDEO_PROVIDER_GROK, 'grok-imagine-video-9')?.heights).toEqual([
      480, 720,
    ]);
  });

  it('has no rule for a retired Veo id', () => {
    expect(videoModelRule(VIDEO_PROVIDER_GEMINI, 'veo-3.1-generate-preview')).toBeUndefined();
  });
});

describe('offeredVideoLimits', () => {
  const omni = videoModelRule(VIDEO_PROVIDER_GEMINI, 'gemini-omni-1.2-flash')!;

  it('narrows the vendor by the admin: shapes, largest size and longest', () => {
    const offered = offeredVideoLimits(omni, { maxSeconds: 10, maxHeight: 720, shapes: ['16:9'] });

    expect(offered).toMatchObject({ maxSeconds: 10, heights: [360, 720], shapes: ['16:9'] });
  });

  it('never offers no size at all', () => {
    const grok = videoModelRule(VIDEO_PROVIDER_GROK, 'grok-imagine-video')!;

    expect(offeredVideoLimits(grok, { ...CAPS, maxHeight: 360 }).heights).toEqual([480]);
  });
});

describe('videoShotRefusal', () => {
  const omni = offeredVideoLimits(
    videoModelRule(VIDEO_PROVIDER_GEMINI, 'gemini-omni-1.2-flash')!,
    CAPS,
  );

  it('lets a clip inside the limits through', () => {
    expect(
      videoShotRefusal(omni, { durationSeconds: 15, aspectRatio: '9:16', heightPixels: 1080 }),
    ).toBeNull();
  });

  it('answers a too long clip in words with the longest, and never cuts it', () => {
    const refusal = videoShotRefusal(omni, {
      durationSeconds: 45,
      aspectRatio: '16:9',
      heightPixels: 720,
    });

    expect(refusal).toMatchObject({ code: 'VIDEO_LENGTH_NOT_SUPPORTED', allowed: 15 });
    expect(refusal?.message).toContain('45 seconds');
    expect(refusal?.message).toContain('15 seconds');
  });

  it('answers a too short clip, a square shape on Omni and a size not offered', () => {
    expect(
      videoShotRefusal(omni, { durationSeconds: 2, aspectRatio: '16:9', heightPixels: 720 }),
    ).toMatchObject({ code: 'VIDEO_LENGTH_NOT_SUPPORTED', allowed: 3 });
    expect(
      videoShotRefusal(omni, { durationSeconds: 5, aspectRatio: '1:1', heightPixels: 720 }),
    ).toMatchObject({ code: 'VIDEO_SHAPE_NOT_SUPPORTED' });
    expect(
      videoShotRefusal(omni, { durationSeconds: 5, aspectRatio: '16:9', heightPixels: 500 }),
    ).toMatchObject({ code: 'VIDEO_SIZE_NOT_SUPPORTED', allowed: 1080 });
  });

  it('refuses a length that is not a whole number of seconds', () => {
    expect(
      videoShotRefusal(omni, { durationSeconds: 5.5, aspectRatio: '16:9', heightPixels: 720 }),
    ).toMatchObject({ code: 'VIDEO_LENGTH_NOT_SUPPORTED' });
  });
});

describe('defaultVideoHeight', () => {
  it('takes the admin default when offered, else the largest below it, else the smallest', () => {
    expect(defaultVideoHeight([480, 720, 1080], 720)).toBe(720);
    expect(defaultVideoHeight([360, 720], 480)).toBe(360);
    expect(defaultVideoHeight([480, 720], 360)).toBe(480);
  });
});
