import { Global, Module } from '@nestjs/common';

/**
 * WP5: probe, workspace, tools and the PREFLIGHT, ACQUIRE and SCAN stages. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_SOURCE_PROBE_PORT, HIGHLIGHT_MEDIA_WORKSPACE_PORT, HIGHLIGHT_MEDIA_TOOL_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 */
@Global()
@Module({})
export class HighlightMediaModule {}
