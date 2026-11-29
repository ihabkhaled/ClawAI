import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CurrentUser, Public } from '@claw/shared-auth';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type SamlCallbackDto,
  samlCallbackSchema,
  type SetOrgSsoMetadataDto,
  setOrgSsoMetadataSchema,
} from '../dto/saml.dto';
import { SamlService } from '../services/saml.service';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import { AgentAuthRateLimit } from '../../auth-rate-limit/decorators/agent-auth-rate-limit.decorator';
import { AgentAuthRateLimitPolicy } from '../../auth-rate-limit/enums/agent-auth-rate-limit-policy.enum';

@Controller('agent/organizations/:slug/sso')
export class SamlController {
  constructor(private readonly service: SamlService) {}

  @Post('metadata')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setMetadata(
    @CurrentUser() user: AuthenticatedUser,
    @Param('slug') slug: string,
    @Body(new ZodValidationPipe(setOrgSsoMetadataSchema)) dto: SetOrgSsoMetadataDto,
  ): Promise<void> {
    return this.service.setMetadata(slug, user.id, dto);
  }

  /**
   * SAML POST-binding callback. Public — the IdP signs the response and the
   * verifier requires the org's saved issuer AND a certificate whose SHA-256
   * fingerprint the org saved, with the signature covering the returned
   * identity (`saml-verifier.utility.ts`; none saved means refused). The
   * response payload is intentionally minimal (just the validated nameId +
   * attributes). Nothing may create a session from it yet: conditions and
   * replay are not checked.
   */
  @Post('callback')
  @AgentAuthRateLimit(AgentAuthRateLimitPolicy.SSO_CALLBACK)
  @Public()
  @HttpCode(HttpStatus.OK)
  async callback(
    @Param('slug') slug: string,
    @Body(new ZodValidationPipe(samlCallbackSchema)) dto: SamlCallbackDto,
  ): Promise<{ nameId: string; orgId: string; attributes: { name: string; values: string[] }[] }> {
    return this.service.handleCallback(slug, dto);
  }
}
