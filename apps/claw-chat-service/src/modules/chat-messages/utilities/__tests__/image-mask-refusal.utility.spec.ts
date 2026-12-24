import { ImageMaskRefusalCode } from '../../../../common/enums';
import { IMAGE_MASK_REFUSAL_TEXT } from '../../constants/image-mask-refusal.constants';
import {
  imageMaskRefusalResponse,
  readImageMaskRefusalCode,
  readImageRefusalMax,
  readMaskFileId,
} from '../image-mask-refusal.utility';

// Pack §81: a drawn mask travels frontend -> chat metadata -> image-service,
// and image-service's two 422 codes come back as a finished, translated notice.
describe('image mask refusal', () => {
  describe('readMaskFileId', () => {
    it('reads the mask id off user-message metadata', () => {
      expect(readMaskFileId({ fileIds: ['a'], maskFileId: 'mask-1' })).toBe('mask-1');
    });

    it.each([null, undefined, 'x', 3, {}, { maskFileId: 5 }, { maskFileId: '' }])(
      'returns undefined for %p',
      (metadata) => {
        expect(readMaskFileId(metadata)).toBeUndefined();
      },
    );
  });

  describe('readImageMaskRefusalCode', () => {
    it.each([ImageMaskRefusalCode.MASK_INVALID, ImageMaskRefusalCode.MASK_NOT_SUPPORTED])(
      'recognises a 422 carrying %s',
      (code) => {
        expect(readImageMaskRefusalCode(422, { code })).toBe(code);
      },
    );

    it('recognises the too-many-pictures 422 and the pictures-off 503', () => {
      expect(readImageMaskRefusalCode(422, { code: 'IMAGE_TOO_MANY_REFERENCES' })).toBe(
        ImageMaskRefusalCode.TOO_MANY_REFERENCES,
      );
      expect(readImageMaskRefusalCode(503, { code: 'IMAGE_GENERATION_DISABLED' })).toBe(
        ImageMaskRefusalCode.PICTURES_DISABLED,
      );
      expect(readImageMaskRefusalCode(500, { code: 'IMAGE_GENERATION_DISABLED' })).toBeUndefined();
    });

    it('recognises the two content check codes', () => {
      expect(readImageMaskRefusalCode(422, { code: 'CONTENT_NOT_ALLOWED' })).toBe(
        ImageMaskRefusalCode.CONTENT_NOT_ALLOWED,
      );
      expect(readImageMaskRefusalCode(503, { code: 'CONTENT_CHECK_UNAVAILABLE' })).toBe(
        ImageMaskRefusalCode.CONTENT_CHECK_UNAVAILABLE,
      );
    });

    it('ignores other statuses, other codes and non-objects', () => {
      expect(readImageMaskRefusalCode(400, { code: 'IMAGE_MASK_INVALID' })).toBeUndefined();
      expect(readImageMaskRefusalCode(422, { code: 'IMAGE_EDIT_UNAVAILABLE' })).toBeUndefined();
      expect(readImageMaskRefusalCode(422, null)).toBeUndefined();
      expect(readImageMaskRefusalCode(422, 'IMAGE_MASK_INVALID')).toBeUndefined();
      expect(readImageMaskRefusalCode(422, { code: 7 })).toBeUndefined();
    });
  });

  describe('readImageRefusalMax', () => {
    it('reads a whole-number max off the body', () => {
      expect(readImageRefusalMax({ code: 'X', max: 4 })).toBe(4);
      expect(readImageRefusalMax({ max: 0 })).toBe(0);
    });

    it.each([null, 'x', {}, { max: '4' }, { max: 1.5 }, { max: -1 }, { max: Number.NaN }])(
      'returns undefined for %p',
      (data) => {
        expect(readImageRefusalMax(data)).toBeUndefined();
      },
    );
  });

  it('names the maximum in the stored text and on the notice for too many pictures', () => {
    const response = imageMaskRefusalResponse(
      ImageMaskRefusalCode.TOO_MANY_REFERENCES,
      'IMAGE_GEMINI',
      'gemini-nano-banana-2.1',
      Date.now(),
      false,
      4,
    );
    expect(response.imageMaskRefusal).toEqual({
      code: ImageMaskRefusalCode.TOO_MANY_REFERENCES,
      max: 4,
    });
    expect(response.content).toContain('4');
  });

  it('falls back to the plain text when the refusal carries no maximum', () => {
    const response = imageMaskRefusalResponse(
      ImageMaskRefusalCode.TOO_MANY_REFERENCES,
      'IMAGE_OPENAI',
      'gpt-image-2.6-flare',
      Date.now(),
      false,
    );
    expect(response.imageMaskRefusal).toEqual({ code: ImageMaskRefusalCode.TOO_MANY_REFERENCES });
    expect(response.content).toBe(
      IMAGE_MASK_REFUSAL_TEXT[ImageMaskRefusalCode.TOO_MANY_REFERENCES],
    );
  });

  it('has a stored text for every refusal code, including pictures switched off', () => {
    for (const code of Object.values(ImageMaskRefusalCode)) {
      expect(IMAGE_MASK_REFUSAL_TEXT[code].length).toBeGreaterThan(0);
    }
  });

  it('builds a finished reply that names the code and starts no generation', () => {
    const response = imageMaskRefusalResponse(
      ImageMaskRefusalCode.MASK_NOT_SUPPORTED,
      'IMAGE_GEMINI',
      'gemini-2.5-flash-image',
      Date.now(),
      false,
    );
    expect(response.imageMaskRefusal).toEqual({ code: ImageMaskRefusalCode.MASK_NOT_SUPPORTED });
    expect(response.content).toBe(IMAGE_MASK_REFUSAL_TEXT[ImageMaskRefusalCode.MASK_NOT_SUPPORTED]);
    expect(response.imageGenerationId).toBeUndefined();
    expect(response.finishReason).toBe('stop');
  });
});
