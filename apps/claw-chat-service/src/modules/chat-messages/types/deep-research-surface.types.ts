import type { DeepResearchEvidence } from '@claw/shared-types';
import type { ZodTypeAny } from 'zod';

import type { ChatMessage, RoutingMode } from '../../../generated/prisma';
import type {
  DeepResearchMessageState,
  DeepResearchModelWarning,
} from '../enums/deep-research-state.enum';
import type { DeepResearchSurfaceKind } from '../enums/deep-research-surface-kind.enum';
import type { ResearchEnrichResult } from './research-enricher.types';

/** The request of a surface as it was validated at the send, kept so the run is made from the same words. */
export type DeepResearchSurfaceRequest = Record<string, unknown>;

/** What the placeholder card remembers (in its `deepResearch.surface` metadata) until the sources are ready. */
export type DeepResearchSurfacePlan = {
  kind: DeepResearchSurfaceKind;
  threadId: string;
  /** The id of the user message stored at the send; its content is the question. */
  userMessageId: string;
  /** The validated request without its text (the text is the user message's content). */
  request: DeepResearchSurfaceRequest;
};

/** What the user's message of a surface run carries (`metadata.deepResearchSurface`). */
export type DeepResearchSurfaceMarker = {
  kind: DeepResearchSurfaceKind;
  /** The id of the placeholder card of the job. */
  cardId: string;
};

/** The sources of one job, packed once for every model of the run. */
export type DeepResearchSurfaceSources = {
  jobId: string;
  /** What every model is given: the grounding rules and the fenced sources, citing `[n]` by the job's own numbers. */
  result: ResearchEnrichResult;
};

/** The scope a surface run is made in. Everything the run starts inherits it. */
export type DeepResearchSurfaceScope = {
  sources: DeepResearchSurfaceSources;
  marker: DeepResearchSurfaceMarker;
  /** The user message already stored at the send: the first user message the run would store is this one. */
  adoptUserMessageId?: string;
  /** A re-run: its user message is stored again, as a new turn that does not count against the daily limit. */
  rerun: boolean;
  /** Set once the adoption (or the re-run's first message) happened. */
  consumed: boolean;
};

/** What a window-and-budget packing needs from the picked models. */
export type DeepResearchSurfaceBudget = {
  contextWindowTokens: number;
  outputTokens: number;
  windowPercent: number;
  maxSources: number;
  excerptChars: number;
};

export type DeepResearchSurfacePick = { provider: string; model: string };

/** A model and how many times a surface calls it. */
export type DeepResearchSurfacePickRuns = DeepResearchSurfacePick & { runs: number };

/** The plan of a start: what the job is about and which models will answer. */
export type DeepResearchSurfaceStartInput = {
  kind: DeepResearchSurfaceKind;
  userId: string;
  threadId: string;
  topic: string;
  /** The text stored on the user message at the send. */
  content: string;
  picks: readonly DeepResearchSurfacePick[];
  confirmedPaid: boolean;
  confirmedPriceMicroUsd?: number;
  budgetMicroUsd?: number;
  clientRequestId?: string;
  request: DeepResearchSurfaceRequest;
};

export type DeepResearchSurfaceAccepted = { messageId: string; threadId: string };

export type { DeepResearchEvidence };

/** Runs one surface from its validated request; the chat service registers it, so no import cycle is needed. */
export type DeepResearchSurfaceRunner = (
  kind: DeepResearchSurfaceKind,
  userId: string,
  request: DeepResearchSurfaceRequest,
) => Promise<unknown>;

/** What a surface hands over when its send asked for Deep research and every ordinary check has passed. */
export type DeepResearchSurfaceSend = {
  kind: DeepResearchSurfaceKind;
  userId: string;
  /** The validated request as the surface received it. */
  request: DeepResearchSurfaceRequest;
  /** The text the user typed (or, for Repair, the text of the answer being repaired). */
  topic: string;
  /** The models the surface will ask, when it names them; the first one is the job's model. */
  picks: readonly DeepResearchSurfacePick[];
  /** A local-only conversation: the web and a cloud writer are off the table. */
  localOnly: boolean;
};

/** The user message a re-run starts from: where it lives and the marker it carries. */
export type DeepResearchSurfaceRerunInput = {
  userId: string;
  userMessage: { threadId: string; metadata: unknown };
};

/** The card of a job as a surface run sees it. */
export type DeepResearchSurfaceCard = {
  card: ChatMessage;
  jobId: string;
  state: DeepResearchMessageState;
  /** `sources-only` on a card that kept the sources because no model was asked: no result, so the job is refunded. */
  partialReason: string | undefined;
  plan: DeepResearchSurfacePlan;
  provider: string | undefined;
  model: string | undefined;
};

/** What one kind of surface is: its thread title, its routing mode and the validation of its request. */
export type DeepResearchSurfaceSpec = {
  /** The title prefix of the thread the surface makes for itself, the same one its manager would have used. */
  label: (request: DeepResearchSurfaceRequest) => string;
  routingMode: RoutingMode;
  /** The request's own validation, applied again when the run is made from the stored request. */
  schema: ZodTypeAny;
};

/** A surface's entry point in the chat service: who, the validated request, and the bearer the run is made with. */
export type SurfaceEntryPoint = (userId: string, request: never, token: string) => Promise<unknown>;

/** One model of a surface run and what it needs: the same facts as the single-model check. */
export type DeepResearchSurfaceModelCheck = {
  provider: string;
  model: string;
  /** How many times the surface calls this model (a pipeline or chain can call it on several steps). */
  runs: number;
  warnings: DeepResearchModelWarning[];
  /** The tokens of all its runs. */
  estimatedTokens: number;
};

/** The check before a surface's job starts, over EVERY model the surface will run. */
export type DeepResearchSurfacePreflight = {
  models: DeepResearchSurfaceModelCheck[];
  /** The sum over all runs of all models (the worst case for a chain or pipeline). */
  estimatedTokens: number;
  /** Null when the user's plan has no token limit. */
  remainingTokens: number | null;
  fits: boolean;
};

/** The body of `POST deep-research/surfaces/preflight`. */
export type DeepResearchSurfacePreflightBody = { models: DeepResearchSurfacePick[] };
