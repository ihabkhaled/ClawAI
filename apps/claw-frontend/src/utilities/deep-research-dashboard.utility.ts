import {
  DEEP_DASHBOARD_BILLING_KEYS,
  DEEP_DASHBOARD_FAILURE_KEYS,
  DEEP_DASHBOARD_ORIGIN_KEYS,
  DEEP_DASHBOARD_ROUTE_KEYS,
  DEEP_DASHBOARD_STATUS_KEYS,
} from '@/constants/deep-research-dashboard.constants';
import type { DeepDashboardJobStatus } from '@/enums/deep-research-dashboard.enum';
import type { TranslateFunction } from '@/types/i18n.types';

/** 0..1 as a percentage in the reader's locale; null (nothing to divide by) is a dash. */
export function formatDashboardShare(value: number | null, locale: string): string {
  return value === null
    ? '—'
    : new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(value);
}

export function dashboardStatusLabel(status: DeepDashboardJobStatus, t: TranslateFunction): string {
  // A status this build does not know (a newer server) is shown as it is, never as an empty cell.
  const known = Object.entries(DEEP_DASHBOARD_STATUS_KEYS).find(([name]) => name === status);
  return known === undefined ? status : t(known[1]);
}

const labelOf = (
  table: Readonly<Record<string, string>>,
  code: string,
  t: TranslateFunction,
): string => {
  const key = new Map(Object.entries(table)).get(code);
  return key === undefined ? code : t(key);
};

export const dashboardFailureLabel = (code: string, t: TranslateFunction): string =>
  labelOf(DEEP_DASHBOARD_FAILURE_KEYS, code, t);
export const dashboardRouteLabel = (code: string, t: TranslateFunction): string =>
  labelOf(DEEP_DASHBOARD_ROUTE_KEYS, code, t);
export const dashboardOriginLabel = (code: string, t: TranslateFunction): string =>
  labelOf(DEEP_DASHBOARD_ORIGIN_KEYS, code, t);
export const dashboardBillingLabel = (code: string, t: TranslateFunction): string =>
  labelOf(DEEP_DASHBOARD_BILLING_KEYS, code, t);

/** "2 h 5 min" style wait from seconds, in whole units. */
export function formatDashboardWait(seconds: number, locale: string): string {
  const hour = 3600;
  const minute = 60;
  let unit = 'second';
  let divisor = 1;
  if (seconds >= hour) {
    unit = 'hour';
    divisor = hour;
  } else if (seconds >= minute) {
    unit = 'minute';
    divisor = minute;
  }
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(
    Math.round(seconds / divisor),
  );
}

export function formatDashboardDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );
}
