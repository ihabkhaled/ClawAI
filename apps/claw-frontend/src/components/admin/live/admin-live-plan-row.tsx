import { AdminLiveNumberField } from '@/components/admin/live/admin-live-number-field';
import { LivePlanField } from '@/enums/live.enum';
import type { AdminLivePlanRowProps } from '@/types/live-admin.types';

/**
 * One plan's free minutes and paid price, its longest recorded video and concurrent sessions. The
 * last two are optional: blank keeps the platform-wide value below.
 */
export function AdminLivePlanRow({
  row,
  label,
  invalidField,
  t,
  onChange,
}: AdminLivePlanRowProps): React.ReactElement {
  const prefix = `plans.${row.plan}.`;
  const id = `admin-live-plan-${row.plan || 'default'}`;
  return (
    <div
      className="border-border grid grid-cols-1 items-end gap-3 border-b pb-3 last:border-b-0 sm:grid-cols-2 xl:grid-cols-4"
      data-testid={`${id}-row`}
    >
      <p className="text-foreground text-sm font-semibold sm:col-span-2 xl:col-span-4">
        {t('live.admin.plan')}: <bdi>{label}</bdi>
      </p>
      <AdminLiveNumberField
        id={`${id}-free`}
        label={t('live.admin.freeMinutes')}
        value={row.freeMinutes}
        invalid={invalidField === `${prefix}${LivePlanField.FREE_MINUTES}`}
        onChange={(value) => onChange(row.plan, LivePlanField.FREE_MINUTES, value)}
      />
      <AdminLiveNumberField
        id={`${id}-paid`}
        label={t('live.admin.paidPerMinute')}
        value={row.paidUsdPerMinute}
        invalid={invalidField === `${prefix}${LivePlanField.PAID_USD_PER_MINUTE}`}
        onChange={(value) => onChange(row.plan, LivePlanField.PAID_USD_PER_MINUTE, value)}
      />
      <AdminLiveNumberField
        id={`${id}-recorded`}
        label={t('featureAccess.liveAdmin.planRecordedVideo')}
        value={row.recordedVideoMinutes}
        placeholder={t('featureAccess.liveAdmin.platformValue')}
        invalid={invalidField === `${prefix}${LivePlanField.RECORDED_VIDEO_MINUTES}`}
        onChange={(value) => onChange(row.plan, LivePlanField.RECORDED_VIDEO_MINUTES, value)}
      />
      <AdminLiveNumberField
        id={`${id}-sessions`}
        label={t('featureAccess.liveAdmin.planConcurrentSessions')}
        value={row.concurrentSessions}
        placeholder={t('featureAccess.liveAdmin.platformValue')}
        invalid={invalidField === `${prefix}${LivePlanField.CONCURRENT_SESSIONS}`}
        onChange={(value) => onChange(row.plan, LivePlanField.CONCURRENT_SESSIONS, value)}
      />
    </div>
  );
}
