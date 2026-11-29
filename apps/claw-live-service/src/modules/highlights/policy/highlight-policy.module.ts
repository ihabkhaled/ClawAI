import { Global, Module } from '@nestjs/common';

import { HIGHLIGHT_POLICY_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HighlightPolicyRepository } from './repositories/highlight-policy.repository';
import { HighlightPolicyAdminService } from './services/highlight-policy-admin.service';
import { HighlightPolicyService } from './services/highlight-policy.service';

/**
 * The versioned policy and its schema. Provides and exports HIGHLIGHT_POLICY_PORT; @Global, so no
 * other module imports it. HighlightPolicyAdminService is exported for the admin routes (the admin
 * module, same work package).
 */
@Global()
@Module({
  providers: [
    HighlightPolicyRepository,
    HighlightPolicyService,
    HighlightPolicyAdminService,
    { provide: HIGHLIGHT_POLICY_PORT, useExisting: HighlightPolicyService },
  ],
  exports: [HIGHLIGHT_POLICY_PORT, HighlightPolicyAdminService],
})
export class HighlightPolicyModule {}
