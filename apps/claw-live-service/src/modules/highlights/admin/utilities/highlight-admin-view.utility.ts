import {
  type HighlightAdminJobView,
  HighlightErrorCode,
  HighlightJobStatus,
  HighlightStage,
} from '@claw/shared-types';

import { HIGHLIGHT_UPLOAD_PLATFORM_LABEL } from '../../contracts/constants/highlight-policy.constants';
import { highlightQuotaDay } from '../../contracts/utilities/highlight-quota-day.utility';
import {
  parseHighlightFailureReasons,
  toHighlightAdminFailureReasons,
} from '../../contracts/schemas/highlight-failure-reasons.schema';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { HIGHLIGHT_ADMIN_DAY_MS } from '../constants/highlight-admin.constants';
import type { HighlightAdminJobRow, HighlightAdminWindows } from '../types/highlight-admin.types';

export function highlightAdminWindows(now: Date): HighlightAdminWindows {
  return {
    utcDayStart: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
    last24Hours: new Date(now.getTime() - HIGHLIGHT_ADMIN_DAY_MS),
    quotaDay: highlightQuotaDay(now),
  };
}

export function toHighlightAdminJobView(row: HighlightAdminJobRow): HighlightAdminJobView {
  return {
    id: row.id,
    userId: row.userId,
    status: toEnumMember(HighlightJobStatus, row.status) ?? HighlightJobStatus.FAILED,
    currentStage: row.currentStage === null ? null : toEnumMember(HighlightStage, row.currentStage),
    progressPercent: row.progressPercent,
    platform: String(row.sourceKind) === 'UPLOAD' ? HIGHLIGHT_UPLOAD_PLATFORM_LABEL : row.platform,
    durationMs: row.durationMs,
    chargedMicroUsd: Number(row.chargedMicroUsd),
    failureCode:
      row.failureCode === null ? null : toEnumMember(HighlightErrorCode, row.failureCode),
    failureReasons: toHighlightAdminFailureReasons(
      parseHighlightFailureReasons(row.failureReasons),
    ),
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}
