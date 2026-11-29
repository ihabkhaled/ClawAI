import { Global, Module } from '@nestjs/common';

/**
 * WP3: the versioned policy and its schema. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_POLICY_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 */
@Global()
@Module({})
export class HighlightPolicyModule {}
