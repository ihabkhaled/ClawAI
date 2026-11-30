import type { HighlightAdminUserUsage } from '@claw/shared-types';

import { FEATURE_DENIAL_REASON_KEYS } from '@/constants/feature-access.constants';
import type {
  AdminUsageLookupLine,
  AdminUsageLookupResult,
} from '@/types/admin-usage-lookup.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type { LiveAdminUserUsage } from '@/types/live-admin.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { formatBytes } from '@/utilities/format-bytes.utility';
import { liveSecondsToWholeMinutes } from '@/utilities/live-request.utility';

function line(
  id: string,
  t: TranslateFunction,
  value: string,
  params?: Record<string, string | number>,
): AdminUsageLookupLine {
  return { id, label: t(`featureAccess.lookup.fields.${id}`, params), value };
}

function accessText(
  allowed: boolean | null,
  reason: HighlightAdminUserUsage['reason'],
  t: TranslateFunction,
): string {
  if (allowed === null) {
    return t('featureAccess.lookup.unknown');
  }
  if (allowed) {
    return t('featureAccess.lookup.allowed');
  }
  return reason === null ? t('featureAccess.lookup.denied') : t(FEATURE_DENIAL_REASON_KEYS[reason]);
}

function liveLimitLines(
  usage: LiveAdminUserUsage,
  t: TranslateFunction,
  locale: string,
): AdminUsageLookupLine[] {
  const limits = usage.limits;
  if (limits === null) {
    return [];
  }
  const minutes = (seconds: number): string =>
    t('featureAccess.lookup.minutes', { count: liveSecondsToWholeMinutes(seconds) });
  return [
    line('freeMinutesPerMonth', t, minutes(limits.freeSecondsPerMonth)),
    line('paidPerMinute', t, formatMicroUsd(limits.paidMicroUsdPerMinute, locale)),
    line('recordedVideoMax', t, minutes(limits.recordedVideoMaxSeconds)),
    line('concurrentSessions', t, String(limits.maxConcurrentSessions)),
  ];
}

export function describeLiveUserUsage(
  usage: LiveAdminUserUsage,
  t: TranslateFunction,
  locale: string,
): AdminUsageLookupResult {
  return {
    isPlanUnknown: !usage.planKnown,
    lines: [
      line('plan', t, usage.planSlug ?? t('featureAccess.lookup.unknown')),
      line('access', t, accessText(usage.accessAllowed, usage.reason, t)),
      ...liveLimitLines(usage, t, locale),
      line('openSessions', t, String(usage.openSessions)),
      line('chargedThisMonth', t, formatMicroUsd(usage.chargedMicroUsdThisMonth, locale), {
        month: usage.month,
      }),
    ],
    sections: [
      {
        id: 'months',
        title: t('featureAccess.lookup.months'),
        rows: usage.months.map((month) =>
          t('featureAccess.lookup.monthRow', {
            month: month.month,
            free: liveSecondsToWholeMinutes(month.freeSecondsUsed),
            paid: liveSecondsToWholeMinutes(month.paidSeconds),
          }),
        ),
      },
    ],
  };
}

function highlightLimitLines(
  usage: HighlightAdminUserUsage,
  t: TranslateFunction,
): AdminUsageLookupLine[] {
  const monthly = usage.limits?.jobsPerMonth;
  const monthText =
    monthly === undefined || monthly === null
      ? String(usage.jobsUsedThisMonth)
      : `${String(usage.jobsUsedThisMonth)} / ${String(monthly)}`;
  const probes = usage.probesToday === null ? t('featureAccess.lookup.unknown') : usage.probesToday;
  return [
    line('jobsThisMonth', t, monthText),
    line('jobsDay', t, String(usage.jobsLast24Hours)),
    line('activeJobs', t, String(usage.activeJobs)),
    line('probesToday', t, `${String(probes)} / ${String(usage.probesPerDay)}`),
  ];
}

export function describeHighlightUserUsage(
  usage: HighlightAdminUserUsage,
  t: TranslateFunction,
  locale: string,
): AdminUsageLookupResult {
  return {
    isPlanUnknown: !usage.planKnown,
    lines: [
      line('plan', t, usage.planSlug ?? t('featureAccess.lookup.unknown')),
      line('access', t, accessText(usage.accessAllowed, usage.reason, t)),
      ...highlightLimitLines(usage, t),
      line('storedClips', t, formatBytes(usage.storedClipBytes)),
      line('platformCost', t, formatMicroUsd(usage.platformCostThisMonthMicroUsd, locale)),
    ],
    sections: [
      {
        id: 'jobs',
        title: t('featureAccess.lookup.recentJobs'),
        rows: usage.recentJobs.map((job) =>
          t('featureAccess.lookup.jobRow', {
            id: job.id,
            status: t(`highlights.jobStatus.${job.status}`),
            charged: formatMicroUsd(job.chargedMicroUsd, locale),
          }),
        ),
      },
    ],
  };
}
