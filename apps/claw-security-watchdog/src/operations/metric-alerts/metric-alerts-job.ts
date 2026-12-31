/**
 * Prometheus has no Alertmanager in this stack, so a firing rule reaches nobody. This reads the firing alerts and
 * records each new one as a watchdog event, which the alert dispatcher mails (critical) or puts in the digest
 * (warning). The text of an alert comes from our own rule files; it is still cut to a fixed length.
 */
import { randomUUID } from 'node:crypto';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities/url-guard';
import type { WatchdogEvent } from '../../shared/event-bus';
import { logger } from '../../shared/logger';
import { getDatabase } from '../../shared/mongo-client';
import {
  METRIC_ALERTS_COLLECTION,
  METRIC_ALERTS_COMPONENTS,
  METRIC_ALERTS_DOMAIN,
  METRIC_ALERTS_MAX,
  METRIC_ALERTS_MAX_TEXT,
  METRIC_ALERTS_SOURCE,
  METRIC_ALERTS_TIMEOUT_MS,
} from './metric-alerts.constants';

export interface FiringAlert {
  name: string;
  component: string;
  critical: boolean;
  summary: string;
}

export interface MetricAlertsStore {
  /** The names that were firing at the last read. */
  load(): Promise<string[]>;
  save(names: string[]): Promise<void>;
}

interface StoredState {
  _id: 'latest';
  firing: string[];
}

export const mongoMetricAlertsStore: MetricAlertsStore = {
  async load() {
    const found = await (
      await getDatabase()
    )
      .collection<StoredState>(METRIC_ALERTS_COLLECTION)
      .findOne({ _id: 'latest' });
    return found?.firing ?? [];
  },
  async save(firing) {
    await (
      await getDatabase()
    )
      .collection<StoredState>(METRIC_ALERTS_COLLECTION)
      .replaceOne({ _id: 'latest' }, { firing }, { upsert: true });
  },
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, METRIC_ALERTS_MAX_TEXT) : '';
}

/** The firing alerts of our components, one per alert name. Throws when the answer is not Prometheus's. */
export function parseFiringAlerts(body: unknown): FiringAlert[] {
  const alerts = record(record(body)['data'])['alerts'];
  if (record(body)['status'] !== 'success' || !Array.isArray(alerts)) {
    throw new Error('not a Prometheus alerts answer');
  }
  const found = new Map<string, FiringAlert>();
  for (const entry of alerts) {
    const labels = record(record(entry)['labels']);
    const name = text(labels['alertname']);
    const component = text(labels['component']);
    if (record(entry)['state'] !== 'firing' || name === '') continue;
    if (!METRIC_ALERTS_COMPONENTS.includes(component)) continue;
    found.set(name, {
      name,
      component,
      critical: labels['severity'] === 'critical',
      summary: text(record(record(entry)['annotations'])['summary']) || name,
    });
    if (found.size >= METRIC_ALERTS_MAX) break;
  }
  return [...found.values()];
}

export async function readPrometheusAlerts(baseUrl: string): Promise<FiringAlert[]> {
  const url = new URL('/api/v1/alerts', baseUrl).toString();
  const response = await fetch(assertSafeRequestUrl(url, declaredHost(url)), {
    redirect: 'error',
    signal: AbortSignal.timeout(METRIC_ALERTS_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Prometheus answered ${String(response.status)}`);
  }
  return parseFiringAlerts(await response.json());
}

export interface MetricAlertsJobDeps {
  read: () => Promise<FiringAlert[]>;
  store: MetricAlertsStore;
  emit: (event: WatchdogEvent) => void;
  now: () => Date;
}

/** One read; an event only for an alert that started or stopped since the last one. A failed read changes nothing. */
export async function runMetricAlertsJob(deps: MetricAlertsJobDeps): Promise<void> {
  const firing = await deps.read();
  // A history that cannot be read is empty: what fires is reported again, never dropped.
  const before = await deps.store.load().catch((error: unknown) => {
    logger.warn({ error: (error as Error).message }, 'metric alerts: earlier result unreadable');
    return [] as string[];
  });
  const event = (
    severity: WatchdogEvent['severity'],
    summary: string,
    rawEvidence: Record<string, unknown>,
  ): WatchdogEvent => ({
    id: randomUUID(),
    domain: METRIC_ALERTS_DOMAIN,
    severity,
    source: METRIC_ALERTS_SOURCE,
    detectedAt: deps.now().toISOString(),
    summary,
    rawEvidence,
  });
  for (const alert of firing.filter((item) => !before.includes(item.name))) {
    deps.emit(
      event(alert.critical ? 'confirmed-threat' : 'suspicious', `${alert.name}: ${alert.summary}`, {
        kind: 'metric-alert',
        alertName: alert.name,
        component: alert.component,
      }),
    );
  }
  const names = firing.map((item) => item.name);
  for (const name of before.filter((item) => !names.includes(item))) {
    deps.emit(event('info', `Cleared: ${name}`, { kind: 'metric-alert-cleared', alertName: name }));
  }
  await deps.store.save(names);
}
