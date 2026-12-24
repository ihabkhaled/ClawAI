import { ChartKind } from './scene.enums';
import type { ScenePart } from './scene.types';

export const FRAME_ROUNDING = 2;

// invariant(math): a smaller frame has no room for one glyph
export const MIN_FRAME_EDGE = 16;

// invariant(security): a larger canvas would exhaust the memory of the worker
export const MAX_FRAME_EDGE = 4096;
/** The caption never takes more than this share of the height from the drawing. */
// invariant(math): the drawing keeps more than half of the frame height
export const MAX_RESERVE_SHARE = 0.4;

export const NO_PICTURES: ScenePart['pictures'] = [];

export const GRID_LINES = 4;

export const FULL_TURN = Math.PI * 2;

export const EASING_POWER = 3;

export const WIDE_RATIO = 1.15;

/** A line chart's plot is at most this tall for its width, so a tall frame does not stretch it. */
export const LINE_PLOT_RATIO = 0.85;

export const LANDSCAPE_RATIO = 1.15;

export const SPLIT_SHARE = 0.46;

/** How much bigger type and rows are made, by the height-to-width ratio of the frame: tall, square, wide. */
export const TYPE_SCALE = { tall: 1.5, square: 1.3, wide: 1.25 } as const;
export const TALL_RATIO = 1.3;
export const SQUARE_RATIO = 0.9;

export const GRID_STEP_UNITS = 8;

// invariant(security): a hostile chart range must not draw endless lines
export const MAX_GRID_LINES = 60;

// Bidi overrides and isolates would let a spec reorder what a viewer reads.
export const BIDI_CONTROLS = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/gu;

export const LONE_SURROGATES = /[\uD800-\uDFFF]/gu;

export const NON_CHARACTERS = /[\uFFFE\uFFFF\uFDD0-\uFDEF]/gu;

export const STRONG_RTL =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

export const STRONG_LTR = /\p{L}/u;

export const FULL_WIDTH_FORMS = /[\u3000-\u303F\uFF00-\uFFEF]/u;

export const MARK = /^\p{M}/u;

export const SPACE = /\s/u;

export const DIGIT = /\p{Nd}/u;

export const UPPER = /\p{Lu}/u;

export const XML_ESCAPES: ReadonlyMap<string, string> = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&apos;'],
  // So a title that says url( or @import is drawn, not taken for a stylesheet of ours and refused.
  ['(', '&#40;'],
  ['@', '&#64;'],
]);

export const graphemeSegmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

export const wordSegmenters = new Map<string, Intl.Segmenter>();

export const ITEM_KEYS = ['text', 'label', 'title', 'heading', 'name'] as const;

export const LABEL_KEYS = ['label', 'name', 'x', 'title'] as const;

export const VALUE_KEYS = ['value', 'y', 'amount'] as const;

export const POINT_LIST_KEYS = ['points', 'data', 'series'] as const;

export const KIND_WORDS: ReadonlyMap<string, ChartKind> = new Map([
  ['bar', ChartKind.BAR],
  ['bars', ChartKind.BAR],
  ['column', ChartKind.BAR],
  ['line', ChartKind.LINE],
  ['area', ChartKind.LINE],
  ['pie', ChartKind.PIE],
  ['donut', ChartKind.PIE],
]);

export const NUMBER_RUN = /[-+]?\d[\d.,]*/u;

// oxlint-disable-next-line security/detect-unsafe-regex -- groups of three digits in a text already cut to a few characters
export const THOUSANDS_GROUP = /^\d{1,3}([.,]\d{3})+$/u;

export const COUNT_UP_EASING = 3;
