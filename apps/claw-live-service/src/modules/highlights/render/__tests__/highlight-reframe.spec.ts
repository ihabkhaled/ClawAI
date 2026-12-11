import { HighlightClipFraming, HighlightRenditionAspect } from '@claw/shared-types';

import {
  HIGHLIGHT_FOCUS_HEIGHT,
  HIGHLIGHT_FOCUS_WIDTH,
} from '../constants/highlight-focus.constants';
import { HighlightRenderLayout } from '../enums/highlight-render-layout.enum';
import { highlightCaptionFiles } from '../utilities/highlight-caption-files.utility';
import { highlightCropFocus } from '../utilities/highlight-crop-focus.utility';
import { highlightEditCaptions } from '../utilities/highlight-edit-captions.utility';
import { highlightVideoGraph } from '../utilities/highlight-ffmpeg-filter.utility';
import { highlightRenderGeometry } from '../utilities/highlight-render-geometry.utility';

const { PORTRAIT, SQUARE, LANDSCAPE } = HighlightRenditionAspect;

function geometry(aspect: HighlightRenditionAspect, framing?: HighlightClipFraming) {
  return highlightRenderGeometry({
    sourceWidth: 1920,
    sourceHeight: 1080,
    sourceFps: 30,
    aspect,
    maxOutputHeight: 1080,
    ...(framing === undefined ? {} : { framing }),
  });
}

/** Grey frames, flat except for a checkerboard block spanning the given columns. */
function frames(fromColumn: number, toColumn: number, count = 3): Buffer {
  const buffer = Buffer.alloc(HIGHLIGHT_FOCUS_WIDTH * HIGHLIGHT_FOCUS_HEIGHT * count, 100);
  for (let frame = 0; frame < count; frame += 1) {
    for (let y = 0; y < HIGHLIGHT_FOCUS_HEIGHT; y += 1) {
      for (let x = fromColumn; x < toColumn; x += 1) {
        const offset = (frame * HIGHLIGHT_FOCUS_HEIGHT + y) * HIGHLIGHT_FOCUS_WIDTH + x;
        buffer[offset] = (x + y + frame) % 2 === 0 ? 255 : 0;
      }
    }
  }
  return buffer;
}

const WIDE = 16 / 9;
const TALL = 9 / 16;

describe('reframing', () => {
  it('makes a square picture', () => {
    expect(geometry(SQUARE)).toMatchObject({
      width: 1080,
      height: 1080,
      layout: HighlightRenderLayout.FIT_BLUR,
    });
  });

  it('crops only when asked to fill, and never when the shape already matches', () => {
    expect(geometry(PORTRAIT).layout).toBe(HighlightRenderLayout.FIT_BLUR);
    expect(geometry(PORTRAIT, HighlightClipFraming.FIT).layout).toBe(
      HighlightRenderLayout.FIT_BLUR,
    );
    expect(geometry(PORTRAIT, HighlightClipFraming.FILL)).toMatchObject({
      layout: HighlightRenderLayout.CROP,
      sourceAspect: WIDE,
    });
    expect(geometry(LANDSCAPE, HighlightClipFraming.FILL).layout).toBe(
      HighlightRenderLayout.PASSTHROUGH,
    );
  });

  it('keeps the whole picture when the source shape is unknown', () => {
    const unknown = highlightRenderGeometry({
      sourceWidth: null,
      sourceHeight: null,
      sourceFps: null,
      aspect: PORTRAIT,
      maxOutputHeight: 1080,
      framing: HighlightClipFraming.FILL,
    });
    expect(unknown.layout).toBe(HighlightRenderLayout.FIT_BLUR);
  });

  it('cuts the window where the focus says, in numbers only', () => {
    const crop = { ...geometry(SQUARE, HighlightClipFraming.FILL), focus: { x: 0.8, y: 0.5 } };
    expect(highlightVideoGraph(crop, null)).toContain(
      'scale=1080:1080:force_original_aspect_ratio=increase:force_divisible_by=2,' +
        'crop=1080:1080:(iw-ow)*0.8000:(ih-oh)*0.5000',
    );
    expect(highlightVideoGraph(geometry(SQUARE, HighlightClipFraming.FILL), null)).toContain(
      '(iw-ow)*0.5000',
    );
  });

  it('follows the busy part of the picture', () => {
    expect(highlightCropFocus(frames(48, 60), WIDE, TALL).x).toBeGreaterThan(0.7);
    expect(highlightCropFocus(frames(4, 16), WIDE, TALL).x).toBeLessThan(0.3);
    expect(highlightCropFocus(frames(26, 38), WIDE, TALL).x).toBeCloseTo(0.5, 1);
  });

  it('stays in the middle with nothing to go on', () => {
    const middle = { x: 0.5, y: 0.5 };
    expect(highlightCropFocus(Buffer.alloc(0), WIDE, TALL)).toEqual(middle);
    expect(highlightCropFocus(frames(0, 0), WIDE, TALL)).toEqual(middle);
  });
});

describe('the captions of a re-cut', () => {
  const lines = [
    { startMs: 10_000, endMs: 14_000, text: 'هذه أول جملة.', language: 'ar' },
    { startMs: 20_000, endMs: 24_000, text: 'وهذه الثانية.', language: 'ar' },
  ];
  const translated = {
    version: 1,
    targetLanguage: 'fr',
    language: 'fr',
    translated: true,
    translationFailed: false,
    cues: [
      { startMs: 0, endMs: 4000, text: 'Première phrase.' },
      { startMs: 10_000, endMs: 14_000, text: 'Deuxième.' },
    ],
  };

  it('rebuilds them from the transcript for the new range', () => {
    const track = highlightEditCaptions({
      stored: null,
      originalStartMs: 10_000,
      cut: { startMs: 19_000, durationMs: 6000 },
      lines,
      outputLanguage: 'ar',
    });
    expect(track.language).toBe('ar');
    expect(track.cues.map((cue) => cue.text).join(' ')).toContain('وهذه');
    expect(track.cues.map((cue) => cue.text).join(' ')).not.toContain('أول');
    expect(track.cues[0]!.startMs).toBeGreaterThanOrEqual(0);
  });

  it('moves a translated track to the new start and drops what fell outside', () => {
    const track = highlightEditCaptions({
      stored: translated,
      originalStartMs: 10_000,
      cut: { startMs: 12_000, durationMs: 5000 },
      lines,
      outputLanguage: 'fr',
    });
    expect(track.cues).toEqual([{ startMs: 0, endMs: 2000, text: 'Première phrase.' }]);
  });

  it('burns Arabic with the right-to-left mark', () => {
    const track = highlightEditCaptions({
      stored: null,
      originalStartMs: 10_000,
      cut: { startMs: 10_000, durationMs: 5000 },
      lines,
      outputLanguage: 'ar',
    });
    const { assDocument, srtDocument } = highlightCaptionFiles(track, SQUARE, {
      width: 1080,
      height: 1080,
    });
    expect(assDocument).toContain('‏');
    expect(assDocument).toContain('PlayResX: 1080');
    expect(srtDocument).toContain('-->');
  });
});
