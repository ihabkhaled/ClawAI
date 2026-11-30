import { Module } from '@nestjs/common';

import { ThreadGenerationAccessService } from './services/thread-generation-access.service';

/** The entitlements adapter comes from the global EntitlementsModule. */
@Module({
  providers: [ThreadGenerationAccessService],
  exports: [ThreadGenerationAccessService],
})
export class GenerationAccessModule {}
