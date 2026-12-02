import type { HighlightModelRef } from '@claw/shared-types';

import type { HighlightCallSize } from '../../contracts/types/highlight-pricing.types';
import type { HighlightReplacementSource } from '../constants/highlight-fallback.constants';

/** One model a pick can be answered by: the pick itself (index 0) or its replacement N. */
export type HighlightPickLevel = HighlightModelRef & {
  /** 0 is the pick; 1 and 2 are its replacements. */
  index: number;
  supportsVision: boolean;
};

/** What the fallback needs of the job: who pays, which policy chains, and what the picks are. */
export type HighlightFallbackJobFacts = {
  jobId: string;
  userId: string;
  planSlug: string;
  policyVersion: number;
  picks: readonly (HighlightModelRef & { position: number; supportsVision: boolean })[];
};

/** A stored replacement (`highlight_pick_replacements`). */
export type HighlightPickReplacementRecord = HighlightModelRef & {
  position: number;
  sequence: number;
  supportsVision: boolean;
  replacedProvider: string;
  replacedModel: string;
  reasonCode: string;
  source: string;
};

export type HighlightNewPickReplacement = Omit<HighlightPickReplacementRecord, 'source'> & {
  jobId: string;
  source: HighlightReplacementSource;
};

/** A model connector-service offers, with what choosing it needs to know. */
export type HighlightFallbackModel = HighlightModelRef & {
  supportsVision: boolean;
  /** Provider-published prices, micro-USD per million tokens; null = unpublished. */
  inputMicroUsd: number | null;
  outputMicroUsd: number | null;
};

export type HighlightFallbackCatalog = {
  models: readonly HighlightFallbackModel[];
  /** Providers (upper case) whose connector connector-service reports DOWN. */
  downProviders: ReadonlySet<string>;
};

/** What choosing the next model of a pick needs to know. */
export type HighlightFallbackQuery = {
  facts: HighlightFallbackJobFacts;
  position: number;
  /** The model that just failed. */
  failed: HighlightModelRef;
  /** The code of why it failed (chat's code, or HIGHLIGHT_MODEL_REPLY_INVALID). */
  faultCode: string;
  /** The replacement must read images: the pick does, and its calls carry them. */
  needsVision: boolean;
  /** The size of the call being made, which bounds a billed replacement's price. */
  size: HighlightCallSize;
  /** Every model another pick or replacement of this job uses, and every model of this pick. */
  taken: ReadonlySet<string>;
};

export type HighlightFallbackChoice = HighlightModelRef & {
  supportsVision: boolean;
  source: HighlightReplacementSource;
};

/** A model considered as a replacement, before admission has judged it. */
export type HighlightFallbackCandidate = HighlightModelRef & {
  source: HighlightReplacementSource;
  /** Known only for a catalog entry; a chain entry learns it at admission. */
  supportsVision: boolean | null;
};
