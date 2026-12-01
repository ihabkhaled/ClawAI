import { Global, Module } from '@nestjs/common';

import { HIGHLIGHT_POLICY_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HighlightPolicyRepository } from './repositories/highlight-policy.repository';
import { HighlightPolicyService } from './services/highlight-policy.service';

/**
 * The versioned policy and its schema. Provides and exports HIGHLIGHT_POLICY_PORT; @Global, so no
 * other module imports it. The highlight worker loads this module too, so it only reads: the admin
 * writes (HighlightPolicyAdminService, which asks the model catalog with the service token) belong
 * to the admin module, which only the API loads. The repository is exported for them.
 */
@Global()
@Module({
  providers: [
    HighlightPolicyRepository,
    HighlightPolicyService,
    { provide: HIGHLIGHT_POLICY_PORT, useExisting: HighlightPolicyService },
  ],
  exports: [HIGHLIGHT_POLICY_PORT, HighlightPolicyRepository],
})
export class HighlightPolicyModule {}
