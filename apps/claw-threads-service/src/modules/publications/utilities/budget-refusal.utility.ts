import { ForbiddenException, HttpStatus } from '@nestjs/common';

import { ThreadGenerationErrorCode } from '../../../common/enums/thread-generation-error-code.enum';
import { codedErrorBody } from '../../../common/utilities/coded-error-body.utility';
import { generationDeniedError } from '../../generation-access/utilities/generation-access-refusal.utility';
import { featureAccessRefusalSchema } from '../schemas/feature-access-refusal.schema';
import { generationAllowanceRefusalSchema } from '../schemas/generation-allowance-refusal.schema';

/**
 * A 403 from the budget step that the owner can be told about honestly: no access to the feature
 * (role or plan), or the plan's Thread allowance with its numbers (none included, or the month's or
 * the lifetime number used up or held). Only the Thread allowance limits a Thread (ADR-242). Any
 * other body answers null and the caller keeps its own refusal.
 */
export function budgetRefusalFrom(body: unknown): ForbiddenException | null {
  const access = featureAccessRefusalSchema.safeParse(body);
  if (access.success) {
    return generationDeniedError(access.data.reason, access.data.featureState);
  }
  const allowance = generationAllowanceRefusalSchema.safeParse(body);
  if (!allowance.success) return null;
  const { message, feature, used, limit, window } = allowance.data;
  return new ForbiddenException(
    codedErrorBody(message, ThreadGenerationErrorCode.ALLOWANCE_UNAVAILABLE, HttpStatus.FORBIDDEN, {
      feature,
      used,
      limit,
      ...(window ? { window } : {}),
    }),
  );
}
