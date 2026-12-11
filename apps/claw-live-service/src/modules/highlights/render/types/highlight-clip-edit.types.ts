import type { HighlightClipEdit } from '../../../../generated/prisma';
import type {
  HighlightRenderClip,
  HighlightTranscriptLine,
} from './highlight-render-records.types';
import type { HighlightCutRange, HighlightRenderFiles } from './highlight-render.types';

export type HighlightClaimedEdit = HighlightClipEdit;

/** The clip a re-cut is made from, with what its job says about it. */
export type HighlightEditTarget = HighlightRenderClip & {
  job: {
    userId: string;
    status: string;
    durationMs: number;
    outputLanguage: string;
    policyVersion: number;
    planSlug: string;
    clipsExpireAt: Date | null;
    resultsWipedAt: Date | null;
  };
};

export type HighlightEditCaptionInput = {
  /** `highlight_clips.captions`, as stored. */
  stored: unknown;
  /** Where the first cut started: stored cue times count from there. */
  originalStartMs: number;
  cut: HighlightCutRange;
  lines: readonly HighlightTranscriptLine[];
  outputLanguage: string;
};

/** What a finished re-cut writes. */
export type HighlightEditResult = {
  files: HighlightRenderFiles;
  width: number;
  height: number;
  layout: string;
  fps: number;
  captionLanguage: string | null;
};
