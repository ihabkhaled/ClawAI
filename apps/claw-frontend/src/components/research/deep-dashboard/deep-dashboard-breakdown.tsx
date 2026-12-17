import { DEEP_DASHBOARD_STATUS_ORDER } from '@/constants/deep-research-dashboard.constants';
import type {
  DeepDashboardCountListProps,
  DeepDashboardSectionProps,
} from '@/types/deep-research-dashboard.types';
import {
  dashboardFailureLabel,
  dashboardRouteLabel,
  dashboardStatusLabel,
} from '@/utilities/deep-research-dashboard.utility';

function CountList({ title, rows, label, empty }: DeepDashboardCountListProps): React.ReactElement {
  const top = Math.max(1, ...rows.map((row) => row.count));
  return (
    <div className="border-border bg-card rounded-lg border p-3">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((row) => (
            <li key={row.code} className="text-sm">
              <div className="flex justify-between gap-2">
                <span>{label(row.code)}</span>
                <bdi className="tabular-nums">{row.count}</bdi>
              </div>
              <div className="bg-muted h-1.5 rounded">
                <div
                  className="bg-primary h-1.5 rounded"
                  style={{ width: `${String(Math.round((row.count / top) * 100))}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Jobs by status and plan, why pages failed, and how the pages that were read were reached. */
export function DeepDashboardBreakdown({
  overview,
  t,
}: DeepDashboardSectionProps): React.ReactElement {
  const byStatus = DEEP_DASHBOARD_STATUS_ORDER.map((status) => ({
    code: status,
    count: overview.jobs.byStatus[status],
  }));
  const byPlan = overview.jobs.byPlan.map((plan) => ({
    code: plan.planSlug ?? '',
    count: plan.total,
  }));
  const statusLabel = (code: string): string => {
    const status = DEEP_DASHBOARD_STATUS_ORDER.find((candidate) => candidate === code);
    return status === undefined ? code : dashboardStatusLabel(status, t);
  };
  const empty = t('deepResearchDashboard.failures.empty');
  return (
    <section
      aria-label={t('deepResearchDashboard.jobs.byStatus')}
      className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4"
    >
      <CountList
        title={t('deepResearchDashboard.jobs.byStatus')}
        rows={byStatus}
        label={statusLabel}
        empty={empty}
      />
      <CountList
        title={t('deepResearchDashboard.jobs.byPlan')}
        rows={byPlan}
        label={(code) => (code === '' ? t('deepResearchDashboard.jobs.noPlan') : code)}
        empty={empty}
      />
      <CountList
        title={t('deepResearchDashboard.failures.title')}
        rows={overview.failedSources}
        label={(code) => dashboardFailureLabel(code, t)}
        empty={empty}
      />
      <CountList
        title={t('deepResearchDashboard.failures.routesTitle')}
        rows={overview.readRoutes}
        label={(code) => dashboardRouteLabel(code, t)}
        empty={empty}
      />
    </section>
  );
}
