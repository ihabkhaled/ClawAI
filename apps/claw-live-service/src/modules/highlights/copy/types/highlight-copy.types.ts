import type { HighlightCategory, Locale } from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import type { HighlightJudgeMaterial } from '../../selection/types/highlight-selection.types';
import type { highlightCopyEnvelopeSchema } from '../schemas/highlight-copy.schema';

export type HighlightCopyEnvelope = z.infer<typeof highlightCopyEnvelopeSchema>;

/** The three texts of a clip as they are stored: title, description and one tags string. */
export type HighlightClipCopy = {
  title: string;
  description: string;
  tags: string;
};

export type HighlightTemplateCopyInput = {
  reason: string;
  sourceTitle: string | null;
  rank: number;
  category: HighlightCategory;
  startMs: number;
  endMs: number;
  brief: HighlightResearchBrief | null;
  language: Locale;
};

export type HighlightCopyPromptInput = {
  language: Locale;
  category: HighlightCategory;
  startMs: number;
  endMs: number;
  sourceTitle: string | null;
  userNote: string | null;
  styleInstructions?: string | null;
  reason: string;
  material: HighlightJudgeMaterial;
  brief: HighlightResearchBrief | null;
};

/** A clip as COPY reads it. */
export type HighlightCopyClip = {
  id: string;
  rank: number;
  startMs: number;
  endMs: number;
  category: string;
  status: string;
  editedByUser: boolean;
  explanation: unknown;
  candidate: { reason: string };
};
