import { Global, Module } from '@nestjs/common';

/**
 * WP4: holds, charges, caps, estimates. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_CHARGE_PORT, HIGHLIGHT_ESTIMATE_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 */
@Global()
@Module({})
export class HighlightBillingModule {}
