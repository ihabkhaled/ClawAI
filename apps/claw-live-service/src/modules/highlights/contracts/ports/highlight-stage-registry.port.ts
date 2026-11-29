import type { HighlightStage } from '@claw/shared-types';

import type { HighlightStageHandler } from '../types/highlight-stage.types';

/**
 * Stages self-register: there is no shared list to edit. Call `register(this)` in `onModuleInit`.
 * Provided by the engine under HIGHLIGHT_STAGE_REGISTRY.
 *
 * Who registers what (a stage nobody owns would keep the engine off for good):
 * - media: PREFLIGHT, ACQUIRE, SCAN
 * - analysis: TRANSCRIBE, OBSERVE
 * - research: RESEARCH
 * - selection: CANDIDATES, JUDGE
 * - copy: COPY
 * - render: RENDER
 * - jobs (WP3): FINALIZE (rank the clips, send the finished event and notification, enqueue the
 *   uploads through PublicationPort.enqueueForJob). jobs/highlight-jobs.module.ts says so too.
 *
 * Boot rules:
 * - A duplicate stage throws from `register`, and the process fails to boot.
 * - A missing stage must NOT stop the process. Stage handlers arrive over several work packages and
 *   `LIVE_ROLE=api` never runs the engine, so a missing handler would otherwise keep Live
 *   Intelligence from starting. The engine instead disables itself: it claims no job, logs one
 *   error naming the missing stages, and `HighlightEngineHealthPort` reports it as DEGRADED, so
 *   `GET /health` says `highlights: "degraded"` while the service stays up.
 */
export type HighlightStageRegistryPort = {
  /** Throws on a stage that is already registered. */
  register(handler: HighlightStageHandler): void;
  /** The stages in HIGHLIGHT_STAGE_ORDER that have no handler yet; empty when the engine can run. */
  missingStages(): readonly HighlightStage[];
};
