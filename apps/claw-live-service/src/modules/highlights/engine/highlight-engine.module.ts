import { Global, Module } from '@nestjs/common';

/**
 * WP2: lease claim, reconciler, fenced writer, stage registry. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_STAGE_REGISTRY, HIGHLIGHT_FENCED_WRITER, HIGHLIGHT_ENGINE_HEALTH_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 *
 * The engine starts its claim loop and heartbeat only when `currentRoleRunsHighlightEngine()`
 * (common/utilities/live-role.utility.ts) is true: LIVE_ROLE highlight-worker and all, never api. It
 * releases its leases in `onModuleDestroy` or `beforeApplicationShutdown`, never in
 * `onApplicationShutdown` (that runs only after the HTTP server closed; main.ts closes SSE streams
 * with forceCloseConnections). A duplicate stage fails boot; a missing stage only disables the engine
 * (no claims, one error log, `HighlightEngineHealthPort` reports DEGRADED).
 */
@Global()
@Module({})
export class HighlightEngineModule {}
