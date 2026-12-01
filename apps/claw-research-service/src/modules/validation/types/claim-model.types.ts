import type { HighlightModelApiStyle } from '@claw/shared-types';

import type { ClaimModelOutcome } from '../enums/claim-model-outcome.enum';
import type { EvidenceRelation } from '../enums/evidence-relation.enum';
import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';
import type { ClaimMatch, ClaimSentence, ModelClaimPair, ValidationItem } from './validation.types';

/** One sentence offered to the model, under the id the model must answer with. */
export type ModelSentence = {
  id: string;
  /** Source letter, so the model sees which sentences share a source. */
  source: string;
  itemId: string;
  clusterId: string;
  /** Verbatim: the text that becomes a quote. Only a cleaned copy is sent. */
  text: string;
};

/** A pair by sentence ids, as the model named it. */
export type ModelProposal = {
  a: string;
  b: string;
  relation: EvidenceRelation;
};

/** A proposed pair with the id the second call answers with. */
export type ModelCheckPair = {
  id: string;
  left: ModelSentence;
  right: ModelSentence;
  relation: EvidenceRelation;
};

export type ModelPrompt = {
  system: string;
  user: string;
};

/** The model an admin put first in the role, with what a call needs to know about it. */
export type ClaimModelChoice = {
  connector: string;
  model: string;
  style: HighlightModelApiStyle;
  inputPerMillionMicroUsd: number;
  outputPerMillionMicroUsd: number;
};

export type ClaimModelCandidate = {
  provider: string;
  modelAlias: string;
};

export type ClaimModelConnection = {
  apiKey: string;
  baseUrl: string;
};

/** What one dial came back with. */
export type ClaimModelReply = {
  /** Null when the model gave no readable reply. */
  content: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  /** False when the request certainly never reached the provider. */
  sent: boolean;
};

/** What the two calls of one run really cost the platform. */
export type ClaimModelSpend = {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
};

export type ClaimModelRunInput = {
  userId: string;
  runId: string;
  /** The depth the run was admitted at. */
  depth: number | null;
  bundle: EvidenceBundle;
  queries: readonly string[];
  /** The run's work deadline (epoch ms). */
  deadlineAt: number;
};

export type ClaimModelRunResult = {
  outcome: ClaimModelOutcome;
  pairs: ModelClaimPair[];
  spend: ClaimModelSpend;
  /** Counts only, for the trace and the log. */
  sentences: number;
  proposed: number;
};

export type ClaimModelHoldRequest = {
  userId: string;
  ledgerKey: string;
  worstCaseMicroUsd: number;
  dailyCapMicroUsd: number;
  /** The monthly research money budget per plan slug; absent or null = none. */
  planBudgets: ReadonlyMap<string, number | null>;
  now: Date;
};

export type ResolvedModelPair = {
  left: ClaimSentence;
  right: ClaimSentence;
  relation: EvidenceRelation;
};

/** A sentence with every sentence a model matched to it directly. */
export type ModelGraphNode = {
  sentence: ClaimSentence;
  partners: ClaimMatch[];
};

/** One independent story the model may read sentences from. */
export type ReadableSource = {
  item: ValidationItem;
  clusterId: string;
  sentences: string[];
};

export type ClaimModelRequest = {
  /** The base the request's host is allowed from. */
  base: string;
  url: string;
  body: Record<string, unknown>;
};

/** One run's model session: the held amount and what has been spent so far. */
export type ClaimModelSession = {
  choice: ClaimModelChoice;
  connection: ClaimModelConnection;
  ledgerKey: string;
  heldMicroUsd: number;
  /** When the step must be over (epoch ms). */
  endsAt: number;
  spend: ClaimModelSpend;
};

export type ClaimModelCall = {
  content: string | null;
};
