import type { AssembledContext } from './context.types';
import type { LlmResponse } from './execution.types';

/** What a model-written research query is checked against (ADR-244). */
export type ModelResearchQueryProof = {
  /** The user's own material in the prompt: no long run of it may leave in a query. */
  privateTexts?: readonly string[];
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

/** How many web tool calls one answer's tool loop has taken. */
export type ToolLoopWebBudget = { searches: number; fetches: number };

/** What decides whether a web call a model made inside a tool loop may run (ADR-244 amendment). */
export type ToolLoopWebGate = {
  budget: ToolLoopWebBudget;
  context: AssembledContext;
  /** The tool results the model has read in this loop: untrusted text a query must not be copied from. */
  toolSources: readonly string[];
};

/** The part of an asking reply that says whether it ran tools first. */
export type ResearchReplyToolUse = Pick<LlmResponse, 'pluginCalls' | 'toolTranscript'>;
