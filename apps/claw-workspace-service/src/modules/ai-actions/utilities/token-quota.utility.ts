import { HttpStatus } from '@nestjs/common';
import type { UserEntitlements } from '@claw/shared-entitlements';
import { QuotaWindow } from '@claw/shared-types';

import { BusinessException } from '../../../common/errors/business.exception';
import {
  MIN_USEFUL_OUTPUT_TOKENS,
  TOKEN_QUOTA_ERROR_CODES,
  TOKEN_QUOTA_MESSAGE_KEY,
} from '../constants/token-quota.constants';
import { CloudGenerationError } from './cloud-generation-error';

type EnforcedWindow = { window: QuotaWindow; limit: number; used: number };

/** The window with the least left; unlimited windows (limit null) never count. */
function tightestWindow(quota: UserEntitlements['quota']): EnforcedWindow {
  const day = { window: QuotaWindow.DAY, limit: quota.dailyLimit, used: quota.used };
  const enforced = (quota.windows ?? []).flatMap((entry): EnforcedWindow[] =>
    entry.limit === null ? [] : [{ window: entry.window, limit: entry.limit, used: entry.used }],
  );
  return (enforced.length > 0 ? enforced : [day]).reduce((tight, next) =>
    next.limit - next.used < tight.limit - tight.used ? next : tight,
  );
}

/** Refuses with the window's own code when the prompt plus a minimal answer do not fit. */
export function assertTokenQuotaRoom(quota: UserEntitlements['quota'], promptTokens: number): void {
  if (quota.unlimited || quota.adminBypass === true) {
    return;
  }
  const tightest = tightestWindow(quota);
  if (tightest.limit - tightest.used - promptTokens >= MIN_USEFUL_OUTPUT_TOKENS) {
    return;
  }
  throw new BusinessException(
    TOKEN_QUOTA_MESSAGE_KEY,
    TOKEN_QUOTA_ERROR_CODES[tightest.window],
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

const QUOTA_CODES: ReadonlySet<string> = new Set(Object.values(TOKEN_QUOTA_ERROR_CODES));

/** The quota code of a refusal from this service or from chat-service, else null. */
export function tokenQuotaRefusalCode(error: unknown): string | null {
  const code =
    error instanceof BusinessException || error instanceof CloudGenerationError ? error.code : null;
  return code !== null && QUOTA_CODES.has(code) ? code : null;
}
