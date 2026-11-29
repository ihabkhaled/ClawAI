import { Global, Module } from '@nestjs/common';

/**
 * WP6: the RESEARCH stage and web search. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_RESEARCH_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 */
@Global()
@Module({})
export class HighlightResearchModule {}
