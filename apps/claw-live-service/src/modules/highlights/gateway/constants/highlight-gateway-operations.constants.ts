import { HighlightStage } from '@claw/shared-types';

import {
  HIGHLIGHT_OBSERVE_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_OBSERVE_REQUEST_PREFIX,
  HIGHLIGHT_OBSERVE_SHEETS_PER_REQUEST,
} from '../../analysis/constants/highlight-analysis.constants';
import { HIGHLIGHT_OBSERVE_SYSTEM_PROMPT } from '../../analysis/constants/highlight-observe-prompt.constants';
import { highlightObserveReplySchema } from '../../analysis/schemas/highlight-observe-reply.schema';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import {
  HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_JUDGE_CALL_MAX_IMAGES,
  HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS,
} from '../../contracts/constants/highlight-model-call.constants';
import { HIGHLIGHT_CLIP_RESEARCH_OUTPUT_TOKENS } from '../../copy/constants/highlight-clip-research.constants';
import { HIGHLIGHT_CLIP_RESEARCH_SYSTEM_PROMPT } from '../../copy/constants/highlight-clip-research-prompt.constants';
import { highlightClipResearchReplySchema } from '../../copy/schemas/highlight-clip-research.schema';
import { HIGHLIGHT_COPY_SYSTEM_PROMPT } from '../../copy/constants/highlight-copy-prompt.constants';
import {
  HIGHLIGHT_CAPTION_CORRECTION_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CAPTION_CORRECTION_REQUEST_PREFIX,
  HIGHLIGHT_CAPTION_CORRECTION_SYSTEM_PROMPT,
} from '../../render/constants/highlight-caption-correction.constants';
import {
  HIGHLIGHT_CAPTION_TRANSLATION_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CAPTION_TRANSLATION_REQUEST_PREFIX,
  HIGHLIGHT_CAPTION_TRANSLATION_SYSTEM_PROMPT,
} from '../../render/constants/highlight-caption-translation.constants';
import {
  highlightCaptionCorrectionReplySchema,
  highlightCaptionReplySchema,
} from '../../render/schemas/highlight-caption.schema';
import {
  HIGHLIGHT_BRIEF_SYSTEM_PROMPT,
  HIGHLIGHT_IDENTIFY_SYSTEM_PROMPT,
} from '../../research/constants/highlight-research-prompt.constants';
import {
  HIGHLIGHT_BRIEF_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_IDENTIFY_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_RESEARCH_REQUEST_PREFIX,
} from '../../research/constants/highlight-research.constants';
import {
  highlightBriefReplySchema,
  highlightIdentifyReplySchema,
} from '../../research/schemas/highlight-research-reply.schema';
import { HIGHLIGHT_JUDGE_SYSTEM_PROMPT } from '../../selection/constants/highlight-judge-prompt.constants';
import { HighlightPlatformOperation } from '../enums/highlight-platform-operation.enum';
import type {
  HighlightPickedOperationSpec,
  HighlightPlatformOperationSpec,
} from '../types/highlight-gateway.types';

/**
 * Every platform call the gateway makes for the worker. The system prompt, chain, reply schema and
 * output ceiling come from this table in the API's own code, so a worker that was taken over cannot
 * use the platform's provider keys with its own instructions.
 */
export const HIGHLIGHT_PLATFORM_OPERATIONS: Readonly<
  Record<HighlightPlatformOperation, HighlightPlatformOperationSpec>
> = {
  [HighlightPlatformOperation.OBSERVE]: {
    stage: HighlightStage.OBSERVE,
    chain: HighlightPlatformChain.VISION,
    system: HIGHLIGHT_OBSERVE_SYSTEM_PROMPT,
    schema: highlightObserveReplySchema,
    maxOutputTokens: HIGHLIGHT_OBSERVE_MAX_OUTPUT_TOKENS,
    maxImages: HIGHLIGHT_OBSERVE_SHEETS_PER_REQUEST,
    requestPrefix: HIGHLIGHT_OBSERVE_REQUEST_PREFIX,
  },
  [HighlightPlatformOperation.RESEARCH_IDENTIFY]: {
    stage: HighlightStage.RESEARCH,
    chain: HighlightPlatformChain.TEXT,
    system: HIGHLIGHT_IDENTIFY_SYSTEM_PROMPT,
    schema: highlightIdentifyReplySchema,
    maxOutputTokens: HIGHLIGHT_IDENTIFY_MAX_OUTPUT_TOKENS,
    maxImages: 0,
    requestPrefix: HIGHLIGHT_RESEARCH_REQUEST_PREFIX,
  },
  [HighlightPlatformOperation.RESEARCH_BRIEF]: {
    stage: HighlightStage.RESEARCH,
    chain: HighlightPlatformChain.TEXT,
    system: HIGHLIGHT_BRIEF_SYSTEM_PROMPT,
    schema: highlightBriefReplySchema,
    maxOutputTokens: HIGHLIGHT_BRIEF_MAX_OUTPUT_TOKENS,
    maxImages: 0,
    requestPrefix: HIGHLIGHT_RESEARCH_REQUEST_PREFIX,
  },
  [HighlightPlatformOperation.CAPTION_TRANSLATION]: {
    stage: HighlightStage.RENDER,
    chain: HighlightPlatformChain.TEXT,
    system: HIGHLIGHT_CAPTION_TRANSLATION_SYSTEM_PROMPT,
    schema: highlightCaptionReplySchema,
    maxOutputTokens: HIGHLIGHT_CAPTION_TRANSLATION_MAX_OUTPUT_TOKENS,
    maxImages: 0,
    requestPrefix: HIGHLIGHT_CAPTION_TRANSLATION_REQUEST_PREFIX,
  },
  [HighlightPlatformOperation.CAPTION_CORRECTION]: {
    stage: HighlightStage.RENDER,
    chain: HighlightPlatformChain.TEXT,
    system: HIGHLIGHT_CAPTION_CORRECTION_SYSTEM_PROMPT,
    schema: highlightCaptionCorrectionReplySchema,
    maxOutputTokens: HIGHLIGHT_CAPTION_CORRECTION_MAX_OUTPUT_TOKENS,
    maxImages: 0,
    requestPrefix: HIGHLIGHT_CAPTION_CORRECTION_REQUEST_PREFIX,
  },
  [HighlightPlatformOperation.COPY_CLIP_RESEARCH]: {
    stage: HighlightStage.COPY,
    chain: HighlightPlatformChain.TEXT,
    system: HIGHLIGHT_CLIP_RESEARCH_SYSTEM_PROMPT,
    schema: highlightClipResearchReplySchema,
    maxOutputTokens: HIGHLIGHT_CLIP_RESEARCH_OUTPUT_TOKENS,
    maxImages: 0,
    requestPrefix: HIGHLIGHT_RESEARCH_REQUEST_PREFIX,
  },
};

/** The two user-billed stages. The model comes from the job's own picks. */
export const HIGHLIGHT_PICKED_OPERATIONS: Readonly<
  Record<HighlightStage.JUDGE | HighlightStage.COPY, HighlightPickedOperationSpec>
> = {
  [HighlightStage.JUDGE]: {
    system: HIGHLIGHT_JUDGE_SYSTEM_PROMPT,
    maxPromptChars: HIGHLIGHT_JUDGE_CALL_MAX_PROMPT_CHARS,
    maxOutputTokens: HIGHLIGHT_JUDGE_CALL_MAX_OUTPUT_TOKENS,
    maxImages: HIGHLIGHT_JUDGE_CALL_MAX_IMAGES,
  },
  [HighlightStage.COPY]: {
    system: HIGHLIGHT_COPY_SYSTEM_PROMPT,
    maxPromptChars: HIGHLIGHT_COPY_CALL_MAX_PROMPT_CHARS,
    maxOutputTokens: HIGHLIGHT_COPY_CALL_MAX_OUTPUT_TOKENS,
    maxImages: 0,
  },
};
