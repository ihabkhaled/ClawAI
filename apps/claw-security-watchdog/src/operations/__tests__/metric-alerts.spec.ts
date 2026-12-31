import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import { toEventAlertInput } from '../../alerting/utilities/alert-record-mapper.utility';
import type { WatchdogEvent } from '../../shared/event-bus';
import {
  parseFiringAlerts,
  readPrometheusAlerts,
  runMetricAlertsJob,
  type FiringAlert,
  type MetricAlertsStore,
} from '../metric-alerts/metric-alerts-job';

const NOW = new Date('2026-12-31T10:00:00.000Z');

const raw = (over: Record<string, unknown> = {}, labels: Record<string, unknown> = {}) => ({
  state: 'firing',
  labels: { alertname: 'A', component: 'deep-research', severity: 'critical', ...labels },
  annotations: { summary: 'A job stopped moving' },
  ...over,
});
const answer = (...alerts: unknown[]) => ({ status: 'success', data: { alerts } });

const firing: FiringAlert = {
  name: 'A',
  component: 'deep-research',
  critical: true,
  summary: 'A job stopped moving',
};

function memory(initial: string[] = []): MetricAlertsStore & { names: string[] } {
  const store = {
    names: initial,
    load: () => Promise.resolve(store.names),
    save: (names: string[]) => {
      store.names = names;
      return Promise.resolve();
    },
  };
  return store;
}

async function pass(alerts: FiringAlert[], store: MetricAlertsStore): Promise<WatchdogEvent[]> {
  const events: WatchdogEvent[] = [];
  await runMetricAlertsJob({
    read: () => Promise.resolve(alerts),
    store,
    emit: (event) => events.push(event),
    now: () => NOW,
  });
  return events;
}

describe('parseFiringAlerts', () => {
  it('keeps one firing alert of our component and drops pending and foreign ones', () => {
    const parsed = parseFiringAlerts(
      answer(
        raw(),
        raw(),
        raw({ state: 'pending' }, { alertname: 'B' }),
        raw({}, { component: 'x' }),
      ),
    );
    expect(parsed).toEqual([firing]);
  });

  it('cuts hostile text and survives a broken entry', () => {
    const [alert] = parseFiringAlerts(
      answer(null, 7, raw({ annotations: { summary: 'x'.repeat(5000) } })),
    );
    expect(alert?.summary).toHaveLength(200);
  });

  it('refuses an answer that is not Prometheus, so nothing is cleared by it', () => {
    expect(() => parseFiringAlerts({ status: 'error' })).toThrow();
    expect(() => parseFiringAlerts('<html>')).toThrow();
  });
});

describe('runMetricAlertsJob', () => {
  it('mails a new critical alert once, says when it clears, and can raise it again', async () => {
    const store = memory();
    const [first] = await pass([firing], store);
    expect(first).toMatchObject({ severity: 'confirmed-threat', source: 'metric-alerts' });
    expect(toEventAlertInput(first as WatchdogEvent)).toMatchObject({ severity: 'high' });
    expect(await pass([firing], store)).toEqual([]);
    const cleared = await pass([], store);
    expect(cleared).toMatchObject([{ severity: 'info', summary: 'Cleared: A' }]);
    expect(await pass([firing], store)).toHaveLength(1);
  });

  it('puts a warning in the digest', async () => {
    const [event] = await pass([{ ...firing, critical: false }], memory());
    expect(toEventAlertInput(event as WatchdogEvent)).toMatchObject({ severity: 'low' });
  });

  it('reports again when the earlier result is unreadable', async () => {
    const store = { ...memory(), load: () => Promise.reject(new Error('down')) };
    expect(await pass([firing], store)).toHaveLength(1);
  });

  it('keeps what was firing when Prometheus cannot be read', async () => {
    const store = memory(['A']);
    await expect(
      runMetricAlertsJob({
        read: () => Promise.reject(new Error('down')),
        store,
        emit: () => undefined,
        now: () => NOW,
      }),
    ).rejects.toThrow('down');
    expect(store.names).toEqual(['A']);
  });
});

describe('readPrometheusAlerts', () => {
  it('reads /api/v1/alerts and follows no redirect', async () => {
    const server = createServer((request, response) => {
      if (request.url === '/api/v1/alerts') {
        response.end(JSON.stringify(answer(raw())));
        return;
      }
      response.writeHead(302, { location: '/api/v1/alerts' }).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    await expect(readPrometheusAlerts(url)).resolves.toEqual([firing]);
    server.close();
  });
});
