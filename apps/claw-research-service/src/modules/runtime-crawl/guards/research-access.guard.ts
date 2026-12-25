import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  ENTITLEMENTS_ADAPTER,
  type EntitlementsAdapter,
  hasPlanFeature,
} from '@claw/shared-entitlements';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { trialRefusal } from '../../../common/utilities/trial-refusal.utility';
import { RUNTIME_CRAWL_PLAN_FEATURE } from '../constants/runtime-crawl.constants';
import type { GuardedRuntimeRequest } from '../types/runtime-crawl.types';

/**
 * The plan's research unlock (`allowResearchMode`), asked BEFORE anything else
 * on every user route that spends a search or a page read: `POST
 * /research/search`, `POST /research/fetch` and every runtime-crawl route.
 * Before body validation, before the URL is looked at, before a config row or a
 * run row is read (rule 50 item 2).
 *
 * Those routes are reachable by runtime clients holding only a user token, so
 * chat-service's own gate never runs for them. The service-token routes under
 * `internal/` do not use this guard: their caller applies the plan gate. ADMIN
 * passes through `hasPlanFeature`. Fails CLOSED: an entitlements outage is a
 * 503, never a quiet unlock.
 */
@Injectable()
export class ResearchAccessGuard implements CanActivate {
  private readonly logger = new Logger(ResearchAccessGuard.name);

  constructor(@Inject(ENTITLEMENTS_ADAPTER) private readonly adapter: EntitlementsAdapter) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<GuardedRuntimeRequest>();
    const userId = request.user?.id ?? request.user?.sub;
    if (userId === undefined) {
      throw new BusinessException(
        'errors.auth.unauthorized',
        'UNAUTHORIZED',
        HttpStatus.UNAUTHORIZED,
      );
    }
    // New work asks the way chat does, so an ended trial is refused. Reading saved results does not.
    const lookup = request.method === 'POST' ? {} : { enforceTrial: false };
    const entitlements = await this.adapter
      .getEntitlements(userId, lookup)
      .catch((error: unknown) => {
        const refused = trialRefusal(error);
        if (refused !== null) throw refused;
        this.logger.warn(
          `research_access.unavailable user=${userId}: ${error instanceof Error ? error.message : 'unknown'}`,
        );
        throw new BusinessException(
          'errors.permissions.unavailable',
          ResearchErrorCode.ENTITLEMENTS_UNAVAILABLE,
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      });
    if (!hasPlanFeature(entitlements, RUNTIME_CRAWL_PLAN_FEATURE)) {
      this.logger.log(
        `research_access.denied user=${userId} feature=${RUNTIME_CRAWL_PLAN_FEATURE}`,
      );
      throw new BusinessException(
        'errors.plan.featureDisabled',
        ResearchErrorCode.PLAN_FEATURE_DISABLED,
        HttpStatus.FORBIDDEN,
        { feature: RUNTIME_CRAWL_PLAN_FEATURE },
      );
    }
    return true;
  }
}
