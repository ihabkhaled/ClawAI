import { describe, expect, it } from 'vitest';

import { ImageMaskRefusalCode } from '../../../common/enums';
import { IMAGE_MASK_REFUSAL_TEXT } from '../constants/image-mask-refusal.constants';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';

// The two private steps of a lane, called without the manager's many collaborators.
const manager = Object.create(ParallelExecutionManager.prototype) as ParallelExecutionManager;

describe('a Compare lane whose media the content check refused', () => {
  it.each([
    ImageMaskRefusalCode.CONTENT_NOT_ALLOWED,
    ImageMaskRefusalCode.CONTENT_CHECK_UNAVAILABLE,
  ])('keeps %s from the model reply to the stored message', (code) => {
    const lane = manager['laneExtras']({ imageMaskRefusal: { code } } as never);
    const metadata = manager['buildParallelMessageMetadata'](
      { ...lane, status: 'completed', provider: 'p', model: 'm', latencyMs: 1 } as never,
      'group-1',
    );
    expect(metadata).toMatchObject({ type: 'image_mask_refusal', maskRefusalCode: code });
  });

  it('keeps the mark that media was made before the refusal', () => {
    const lane = manager['laneExtras']({
      imageMaskRefusal: { code: ImageMaskRefusalCode.CONTENT_NOT_ALLOWED, afterResult: true },
    } as never);
    const metadata = manager['buildParallelMessageMetadata'](
      { ...lane, status: 'completed', provider: 'p', model: 'm', latencyMs: 1 } as never,
      'group-1',
    );
    expect(metadata).toMatchObject({ refusalAfterResult: true });
  });

  it('stores an English fallback that fits voice, music, picture and video', () => {
    expect(IMAGE_MASK_REFUSAL_TEXT[ImageMaskRefusalCode.CONTENT_CHECK_UNAVAILABLE]).not.toMatch(
      /video|picture/iu,
    );
  });
});
