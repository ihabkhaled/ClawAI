import type { LlmResponse } from './execution.types';

/** What a model-written research query is checked against (ADR-244). */
export type ModelResearchQueryProof = {
  /** The user's own words: the only proof that a link, an address or a secret may be part of a query. */
  userTexts: readonly string[];
  /** Web pages, files and tool results of this turn: a query copied from one is refused. */
  untrustedTexts: readonly string[];
};

/** What one run has already spent on its models' research requests; shared by every lane of the run. */
export type ModelResearchBudget = {
  searches: number;
  followUps: number;
  /** Epoch ms of the run's first search; undefined before it. */
  firstSearchAtMs?: number;
};

/** The part of an asking reply that says whether it ran tools first. */
export type ResearchReplyToolUse = Pick<LlmResponse, 'pluginCalls' | 'toolTranscript'>;
