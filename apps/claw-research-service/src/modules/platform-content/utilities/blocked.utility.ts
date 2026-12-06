import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import type { PlatformContentBlocked } from '../types/platform-content.types';

export function blocked(
  reason: PlatformContentBlockedReason,
  message: string,
): PlatformContentBlocked {
  return { blocked: true, reason, message };
}

export function isBlocked(value: object): value is PlatformContentBlocked {
  return 'blocked' in value && (value as { blocked?: unknown }).blocked === true;
}

const STATUS_PATTERN = /HTTP (\d{3})/u;

/**
 * The platform's own "no", from the error `platformApiGet` throws (`<LABEL> API answered HTTP 403`).
 * Never worked around: a 401 or 403 stays a refusal.
 */
export function blockedFromError(error: unknown, platform: string): PlatformContentBlocked {
  const message = error instanceof Error ? error.message : '';
  const status = Number(STATUS_PATTERN.exec(message)?.[1] ?? 0);
  if (status === 404 || status === 410) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      `${platform} has no public page at this link.`,
    );
  }
  if (status === 401) {
    return blocked(
      PlatformContentBlockedReason.LOGIN_WALL,
      `${platform} asks for a sign-in to show this.`,
    );
  }
  if (status === 403 || status === 451) {
    return blocked(
      PlatformContentBlockedReason.FORBIDDEN,
      `${platform} refused the public request.`,
    );
  }
  if (status === 429) {
    return blocked(
      PlatformContentBlockedReason.RATE_LIMITED,
      `${platform} is rate limiting public requests.`,
    );
  }
  if (error instanceof Error && error.name === 'PlatformHostRefusedError') {
    return blocked(
      PlatformContentBlockedReason.UNSUPPORTED,
      `${platform} is not on the allowed host list.`,
    );
  }
  return blocked(PlatformContentBlockedReason.UNAVAILABLE, `${platform} did not answer.`);
}
