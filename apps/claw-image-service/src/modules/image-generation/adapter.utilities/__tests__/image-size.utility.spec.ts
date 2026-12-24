import {
  fitToLongestSide,
  geminiImageConfigFor,
  grokImageSizeFor,
  grokQualityFor,
  nearestAspectRatio,
  openAiImageSizeFor,
} from '../image-size.utility';
import { GEMINI_ASPECT_RATIOS } from '../../constants/image-size.constants';

describe('nearestAspectRatio', () => {
  it('picks the listed ratio closest on a log scale', () => {
    expect(nearestAspectRatio(1920, 1080, GEMINI_ASPECT_RATIOS)).toBe('16:9');
    expect(nearestAspectRatio(1080, 1920, GEMINI_ASPECT_RATIOS)).toBe('9:16');
    expect(nearestAspectRatio(1000, 1010, GEMINI_ASPECT_RATIOS)).toBe('1:1');
    expect(nearestAspectRatio(4000, 1000, GEMINI_ASPECT_RATIOS)).toBe('4:1');
  });
});

describe('geminiImageConfigFor', () => {
  it('adds nothing when no size was asked for', () => {
    expect(geminiImageConfigFor({})).toBeUndefined();
    expect(geminiImageConfigFor({ width: 1024 })).toBeUndefined();
  });

  it('adds nothing for a square picture up to 1K', () => {
    expect(geminiImageConfigFor({ width: 1024, height: 1024 })).toBeUndefined();
    expect(geminiImageConfigFor({ width: 512, height: 512 })).toBeUndefined();
  });

  it('sends only the ratio for a 1K picture of another shape', () => {
    expect(geminiImageConfigFor({ width: 1024, height: 576 })).toEqual({ aspectRatio: '16:9' });
  });

  it('steps the size up to 2K and 4K by the longest side', () => {
    expect(geminiImageConfigFor({ width: 2048, height: 2048 })).toEqual({
      aspectRatio: '1:1',
      imageSize: '2K',
    });
    expect(geminiImageConfigFor({ width: 1920, height: 1080 })).toEqual({
      aspectRatio: '16:9',
      imageSize: '2K',
    });
    expect(geminiImageConfigFor({ width: 4096, height: 2304 })).toEqual({
      aspectRatio: '16:9',
      imageSize: '4K',
    });
  });
});

describe('grokImageSizeFor', () => {
  it('adds nothing for a missing or default size', () => {
    expect(grokImageSizeFor({})).toEqual({});
    expect(grokImageSizeFor({ width: 1024, height: 1024 })).toEqual({});
  });

  it('sends the ratio and 2k for a big landscape picture', () => {
    expect(grokImageSizeFor({ width: 2048, height: 1152 })).toEqual({
      aspect_ratio: '16:9',
      resolution: '2k',
    });
  });

  it('sends a portrait ratio', () => {
    expect(grokImageSizeFor({ width: 768, height: 1024 })).toEqual({ aspect_ratio: '3:4' });
  });
});

describe('grokQualityFor', () => {
  it('sends quality only for the model that has the field', () => {
    expect(grokQualityFor('grok-imagine-image', 'low')).toBeUndefined();
    expect(grokQualityFor('grok-imagine-image-2.0', 'low')).toBe('low');
    expect(grokQualityFor('grok-imagine-image-2.0', 'Standard')).toBe('low');
  });

  it('never sends medium: no price row says what it costs', () => {
    expect(grokQualityFor('grok-imagine-image-2.0', 'HD')).toBeUndefined();
    expect(grokQualityFor('grok-imagine-image-2.0', 'high')).toBeUndefined();
    expect(grokQualityFor('grok-imagine-image-2.0', 'medium')).toBeUndefined();
  });

  it('sends nothing for an unknown word or none', () => {
    expect(grokQualityFor('grok-imagine-image-2.0', 'ultra')).toBeUndefined();
    expect(grokQualityFor('grok-imagine-image-2.0', undefined)).toBeUndefined();
  });
});

describe('fitToLongestSide', () => {
  it('leaves a size that fits alone', () => {
    expect(fitToLongestSide({ width: 1024, height: 768 }, 1024)).toEqual({
      width: 1024,
      height: 768,
    });
    expect(fitToLongestSide({}, 1024)).toEqual({});
  });

  it('scales both sides by one factor so the shape is kept', () => {
    expect(fitToLongestSide({ width: 2048, height: 1152 }, 1024)).toEqual({
      width: 1024,
      height: 576,
    });
    expect(fitToLongestSide({ width: 4096, height: 4096 }, 2048)).toEqual({
      width: 2048,
      height: 2048,
    });
  });
});

describe('openAiImageSizeFor', () => {
  it('snaps to the three sizes the price row was written for', () => {
    expect(openAiImageSizeFor({ width: 1920, height: 1080 })).toEqual({
      width: 1536,
      height: 1024,
    });
    expect(openAiImageSizeFor({ width: 1080, height: 1920 })).toEqual({
      width: 1024,
      height: 1536,
    });
    expect(openAiImageSizeFor({ width: 2048, height: 2048 })).toEqual({
      width: 1024,
      height: 1024,
    });
  });

  it('is square when no size was given', () => {
    expect(openAiImageSizeFor({})).toEqual({ width: 1024, height: 1024 });
  });
});
