import { Global, Module } from '@nestjs/common';

/**
 * WP8: the clip store and the media route. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_CLIP_STORE_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 */
@Global()
@Module({})
export class HighlightDeliveryModule {}
