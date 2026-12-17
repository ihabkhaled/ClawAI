import { DEEP_GAUGE_HELP, DEEP_GAUGE_NAMES } from '../constants/deep-gauges.constants';
import type { DeepGaugeSnapshot } from '../types/deep-dashboard.types';

const NAME_BY_KEY = new Map<string, string>(Object.entries(DEEP_GAUGE_NAMES));
const HELP_BY_KEY = new Map<string, string>(Object.entries(DEEP_GAUGE_HELP));

const line = (key: string, value: number): string => {
  const name = NAME_BY_KEY.get(key) ?? key;
  return `# HELP ${name} ${HELP_BY_KEY.get(key) ?? name}\n# TYPE ${name} gauge\n${name} ${String(value)}\n`;
};

/**
 * Prometheus text for one snapshot. A null value leaves its series out (no data is not zero, so a ratio alert
 * cannot fire on silence); with no snapshot at all only `gaugesOk 0` is written.
 */
export function renderGauges(snapshot: DeepGaugeSnapshot | null): string {
  if (snapshot === null) {
    return line('gaugesOk', 0);
  }
  const body = Object.entries(snapshot)
    .map(([key, value]) => (typeof value === 'number' ? line(key, value) : ''))
    .join('');
  return `${body}${line('gaugesOk', 1)}`;
}

export const secondsSince = (since: Date | null, now: Date): number | null =>
  since === null ? null : Math.max(0, Math.round((now.getTime() - since.getTime()) / 1000));
