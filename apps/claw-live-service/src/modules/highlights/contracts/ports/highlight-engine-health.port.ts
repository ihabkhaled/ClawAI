import type { HighlightStage } from '@claw/shared-types';

import type { HighlightEngineState } from '../enums/highlight-engine-state.enum';

/** What `GET /health` shows about the Highlight engine. */
export type HighlightEngineHealth = {
  state: HighlightEngineState;
  /** The stages without a handler; empty unless the state is DEGRADED for that reason. */
  missingStages: readonly HighlightStage[];
};

/**
 * Lets the health check report the engine without importing it. Provided by the engine under
 * HIGHLIGHT_ENGINE_HEALTH_PORT. Live's HealthService reads it as an optional dependency: with no
 * provider (the engine package has not landed) `/health` simply has no `highlights` field.
 * Never throws and never touches the database, so a slow engine cannot fail the Docker health check.
 */
export type HighlightEngineHealthPort = {
  health(): HighlightEngineHealth;
};
