// A new cut of a clip (ADR-280): the form's values and the server's rules, checked next to the field.

import {
  HIGHLIGHT_CLIP_EDIT_MAX_MS,
  HIGHLIGHT_CLIP_EDIT_MIN_MS,
  HighlightClipEditStatus,
  HighlightClipFraming,
  HighlightRenditionAspect,
} from '@claw/shared-types';
import type { HighlightClipEditRequest, HighlightClipView } from '@claw/shared-types';

import { HIGHLIGHT_TIME_PART_PATTERN } from '@/constants/highlight.constants';
import type { HighlightRecutDraft, HighlightRecutProblem } from '@/types/highlight.types';
import { readyHighlightRenditions } from '@/utilities/highlight-clip.utility';
import { formatHighlightTime } from '@/utilities/highlight-format.utility';

export function isHighlightClipRecutting(clip: HighlightClipView): boolean {
  const status = clip.latestEdit?.status;
  return status === HighlightClipEditStatus.QUEUED || status === HighlightClipEditStatus.RENDERING;
}

/** `m:ss` or `h:mm:ss`, with the tenth of a second when there is one. */
export function formatHighlightRecutTime(milliseconds: number): string {
  const tenth = Math.floor((milliseconds % 1000) / 100);
  const whole = formatHighlightTime(milliseconds);
  return tenth === 0 ? whole : `${whole}.${String(tenth)}`;
}

/** Seconds, `m:ss` or `h:mm:ss`, each with an optional fraction on the seconds. Null otherwise. */
export function parseHighlightRecutTime(value: string): number | null {
  const parts = value.trim().split(':');
  if (parts.length > 3 || parts.some((part) => !HIGHLIGHT_TIME_PART_PATTERN.test(part))) {
    return null;
  }
  if (parts.slice(0, -1).some((part) => part.includes('.'))) {
    return null;
  }
  // `Number` refuses a second decimal point, which the pattern lets through.
  const seconds = parts.reduce((total, part) => total * 60 + Number(part), 0);
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
}

/** The form as it opens: the last cut asked for, or the clip as it was made. */
export function highlightRecutDraft(clip: HighlightClipView): HighlightRecutDraft {
  const last = clip.latestEdit;
  return {
    start: formatHighlightRecutTime(last?.startMs ?? clip.startMs),
    end: formatHighlightRecutTime(last?.endMs ?? clip.endMs),
    aspect:
      last?.aspect ??
      readyHighlightRenditions(clip)[0]?.aspect ??
      HighlightRenditionAspect.PORTRAIT,
    framing: last?.framing ?? HighlightClipFraming.FILL,
    captions: last?.captions ?? true,
  };
}

/** The request the form stands for, or what is wrong with it. */
export function checkHighlightRecut(
  clip: HighlightClipView,
  draft: HighlightRecutDraft,
): { request: HighlightClipEditRequest | null; problem: HighlightRecutProblem | null } {
  const refuse = (
    problem: HighlightRecutProblem,
  ): { request: null; problem: HighlightRecutProblem } => ({ request: null, problem });
  const startMs = parseHighlightRecutTime(draft.start);
  const endMs = parseHighlightRecutTime(draft.end);
  if (startMs === null || endMs === null) {
    return refuse({ key: 'highlights.recut.timeInvalid' });
  }
  if (endMs - startMs < HIGHLIGHT_CLIP_EDIT_MIN_MS) {
    return refuse({
      key: 'highlights.recut.tooShort',
      params: { seconds: HIGHLIGHT_CLIP_EDIT_MIN_MS / 1000 },
    });
  }
  if (endMs - startMs > HIGHLIGHT_CLIP_EDIT_MAX_MS) {
    return refuse({
      key: 'highlights.recut.tooLong',
      params: { seconds: HIGHLIGHT_CLIP_EDIT_MAX_MS / 1000 },
    });
  }
  if (clip.sourceDurationMs !== undefined && endMs > clip.sourceDurationMs) {
    return refuse({
      key: 'highlights.recut.pastEnd',
      params: { time: formatHighlightRecutTime(clip.sourceDurationMs) },
    });
  }
  if (startMs >= clip.endMs || endMs <= clip.startMs) {
    return refuse({ key: 'highlights.recut.noOverlap' });
  }
  const { aspect, framing, captions } = draft;
  return { request: { startMs, endMs, aspect, framing, captions }, problem: null };
}
