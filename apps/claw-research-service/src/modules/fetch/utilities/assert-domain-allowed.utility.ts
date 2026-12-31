import { HttpStatus } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { DomainPolicyOutcome } from '../enums/domain-policy-outcome.enum';
import { evaluateDomainPolicy } from './domain-policy.utility';

/** Throws when the operator's lists or the admin block list refuse this address. */
export function assertDomainAllowed(url: string): void {
  const config = AppConfig.get();
  const result = evaluateDomainPolicy(
    url,
    config.RESEARCH_DOMAIN_ALLOWLIST,
    config.RESEARCH_DOMAIN_BLOCKLIST,
  );
  if (result.outcome === DomainPolicyOutcome.BLOCKED) {
    throw new BusinessException(
      result.reason ?? 'Domain blocked by policy',
      ResearchErrorCode.DOMAIN_BLOCKED,
      HttpStatus.FORBIDDEN,
      { url, host: result.host },
    );
  }
  if (result.outcome === DomainPolicyOutcome.NOT_ALLOWED) {
    throw new BusinessException(
      result.reason ?? 'Domain not on allowlist',
      ResearchErrorCode.DOMAIN_NOT_ALLOWED,
      HttpStatus.FORBIDDEN,
      { url, host: result.host },
    );
  }
  if (result.outcome === DomainPolicyOutcome.INVALID_URL) {
    throw new BusinessException(
      result.reason ?? 'Invalid URL',
      ResearchErrorCode.UNSAFE_URL,
      HttpStatus.BAD_REQUEST,
      { url },
    );
  }
}

/**
 * Asked before each request of a page read, redirects included, so a blocked site is never contacted. Only the block
 * lists count here: whether the last address is on the allowlist is judged once the redirects have ended.
 */
export function assertHopNotBlocked(url: string): void {
  try {
    assertDomainAllowed(url);
  } catch (error) {
    if (isDomainBlocked(error)) {
      throw error;
    }
  }
}

export const isDomainBlocked = (error: unknown): boolean =>
  error instanceof BusinessException && error.code === ResearchErrorCode.DOMAIN_BLOCKED;
