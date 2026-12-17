import { PlatformContentStatus } from '../enums/platform-content-status.enum';
import type {
  PlatformContentBlocked,
  PlatformContentMatch,
  PlatformContentOutcome,
  PlatformContentRecord,
} from '../types/platform-content.types';

/** An OK answer; the paid-read cost is named only when there was one. */
export function okOutcome(
  record: PlatformContentRecord,
  costMicroUsd: number,
): PlatformContentOutcome {
  return {
    status: PlatformContentStatus.OK,
    record,
    ...(costMicroUsd > 0 ? { costMicroUsd } : {}),
  };
}

export function blockedOutcome(
  live: PlatformContentBlocked,
  match: PlatformContentMatch,
  costMicroUsd: number,
): PlatformContentOutcome {
  return {
    status: PlatformContentStatus.BLOCKED,
    platform: match.platform,
    reason: live.reason,
    message: `${match.platform} could not be read (${live.reason}): ${live.message}`,
    ...(costMicroUsd > 0 ? { costMicroUsd } : {}),
  };
}
