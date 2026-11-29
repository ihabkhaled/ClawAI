import { Global, Module } from '@nestjs/common';

/**
 * WP2: the job SSE route and event bus. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_EVENT_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 */
@Global()
@Module({})
export class HighlightRealtimeModule {}
