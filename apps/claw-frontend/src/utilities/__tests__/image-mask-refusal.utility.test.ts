import { describe, expect, it } from 'vitest';

import { ImageMaskRefusalCode } from '@/enums/image-mask-refusal-code.enum';
import {
  imageRefusalTextFor,
  readImageMaskRefusal,
  readImageRefusalMax,
} from '@/utilities/image-mask-refusal.utility';

describe('readImageMaskRefusal', () => {
  it.each([
    ['IMAGE_MASK_INVALID', ImageMaskRefusalCode.MaskInvalid],
    ['IMAGE_MASK_NOT_SUPPORTED', ImageMaskRefusalCode.MaskNotSupported],
    ['IMAGE_TOO_MANY_REFERENCES', ImageMaskRefusalCode.TooManyPictures],
    ['IMAGE_GENERATION_DISABLED', ImageMaskRefusalCode.PicturesOff],
    ['CONTENT_NOT_ALLOWED', ImageMaskRefusalCode.ContentNotAllowed],
    ['CONTENT_CHECK_UNAVAILABLE', ImageMaskRefusalCode.ContentCheckUnavailable],
  ])('reads %s from the refusal metadata', (wire, expected) => {
    expect(readImageMaskRefusal({ type: 'image_mask_refusal', maskRefusalCode: wire })).toBe(
      expected,
    );
  });

  it.each([
    [null],
    [{}],
    [{ type: 'image_generation', maskRefusalCode: 'IMAGE_MASK_INVALID' }],
    [{ type: 'image_mask_refusal' }],
    [{ type: 'image_mask_refusal', maskRefusalCode: 'SOMETHING_NEWER' }],
  ])('reads %j as no refusal', (metadata) => {
    expect(readImageMaskRefusal(metadata)).toBeNull();
  });
});

describe('readImageRefusalMax', () => {
  it('reads the maximum off a refusal', () => {
    expect(
      readImageRefusalMax({
        type: 'image_mask_refusal',
        maskRefusalCode: 'IMAGE_TOO_MANY_REFERENCES',
        refusalMax: 4,
      }),
    ).toBe(4);
  });

  it.each([
    [null],
    [{ type: 'image_mask_refusal' }],
    [{ type: 'image_mask_refusal', refusalMax: '4' }],
    [{ type: 'image_mask_refusal', refusalMax: -1 }],
    [{ type: 'image_generation', refusalMax: 4 }],
  ])('reads %j as no maximum', (metadata) => {
    expect(readImageRefusalMax(metadata)).toBeNull();
  });
});

describe('imageRefusalTextFor', () => {
  it('names the maximum when there is one, and falls back when there is none', () => {
    expect(imageRefusalTextFor(ImageMaskRefusalCode.TooManyPictures, 4)).toEqual({
      key: 'chat.maskEdit.refusal.tooMany',
      params: { max: 4 },
    });
    expect(imageRefusalTextFor(ImageMaskRefusalCode.TooManyPictures, null)).toEqual({
      key: 'chat.maskEdit.refusal.tooManyNoMax',
    });
  });

  it('has a key for the two content check codes', () => {
    expect(imageRefusalTextFor(ImageMaskRefusalCode.ContentNotAllowed, null).key).toBe(
      'chat.maskEdit.refusal.contentNotAllowed',
    );
    expect(imageRefusalTextFor(ImageMaskRefusalCode.ContentCheckUnavailable, null).key).toBe(
      'chat.maskEdit.refusal.contentCheckUnavailable',
    );
  });

  it('has a key for every other code', () => {
    expect(imageRefusalTextFor(ImageMaskRefusalCode.PicturesOff, null).key).toBe(
      'chat.maskEdit.refusal.picturesOff',
    );
    expect(imageRefusalTextFor(ImageMaskRefusalCode.MaskInvalid, null).key).toBe(
      'chat.maskEdit.refusal.invalid',
    );
    expect(imageRefusalTextFor(ImageMaskRefusalCode.MaskNotSupported, null).key).toBe(
      'chat.maskEdit.refusal.notSupported',
    );
  });
});
