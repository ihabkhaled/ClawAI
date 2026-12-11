/* eslint-disable security/detect-non-literal-fs-filename -- temporary files and repo paths built here. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import type { WatchdogEvent } from '../../shared/event-bus';
import { parseDeployHistory, type Deployment } from '../deployments/deploy-history';
import { withImpact } from '../deployments/deployment-impact';
import {
  readDeployHistoryTail,
  runDeploymentJob,
  type DeploymentStore,
} from '../deployments/deployment-job';
import { readJobStatuses, resetJobStatuses } from '../job-status';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const NOW = new Date('2026-12-11T10:00:00.000Z');
const HISTORY = [
  `2026-01-01T00:00:00Z ${SHA_A} chat-service`,
  `2026-12-11T09:00:00Z ${SHA_B} frontend security-watchdog nginx-reload`,
  '',
].join('\n');

function memory(): DeploymentStore {
  const rows = new Map<string, Deployment>();
  return {
    addIfNew: async (deployment) => {
      const key = `${deployment.at.toISOString()} ${deployment.sha}`;
      if (rows.has(key)) return false;
      rows.set(key, deployment);
      return true;
    },
    latest: async (limit) => [...rows.values()].reverse().slice(0, limit),
  };
}

afterEach(resetJobStatuses);

describe('deployment history', () => {
  it('reads one deployment per line', () => {
    expect(parseDeployHistory(HISTORY).map((row) => [row.sha, row.services])).toEqual([
      [SHA_A, ['chat-service']],
      [SHA_B, ['frontend', 'security-watchdog', 'nginx-reload']],
    ]);
  });

  it('skips anything that is not exactly that shape', () => {
    const junk = [
      'hello',
      `2026-12-11 ${SHA_A} x`,
      '2026-12-11T09:00:00Z abc x',
      `2026-13-45T09:00:00Z ${SHA_A} x`,
    ].join('\n');
    expect(parseDeployHistory(junk)).toEqual([]);
  });

  it('drops words that are not service names', () => {
    expect(
      parseDeployHistory(`2026-12-11T09:00:00Z ${SHA_A} (no service impact) <script>`)[0]?.services,
    ).toEqual(['service']);
  });
});

describe('deployment job', () => {
  async function run(store: DeploymentStore, text: string | null): Promise<WatchdogEvent[]> {
    const events: WatchdogEvent[] = [];
    await runDeploymentJob({
      read: async () => text,
      store,
      emit: (event) => events.push(event),
      now: () => NOW,
    });
    return events;
  }

  it('marks each recent deployment once, at the time it happened', async () => {
    const store = memory();
    const events = await run(store, HISTORY);
    // The January one is stored but is too old for the timeline.
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      severity: 'info',
      domain: 'container',
      source: 'deployment',
      detectedAt: '2026-12-11T09:00:00.000Z',
      rawEvidence: { kind: 'deployment', sha: SHA_B },
    });
    expect(await store.latest(10)).toHaveLength(2);
    expect(await run(store, HISTORY)).toEqual([]);
  });

  it('says it has no source when there is no file', async () => {
    expect(await run(memory(), null)).toEqual([]);
    expect(readJobStatuses().get('deployment-markers')).toMatchObject({
      state: 'idle',
      reason: 'source-not-configured',
    });
  });
});

describe('reading the history file', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'deploy-history-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('returns null without a file and whole lines of a very large one', async () => {
    expect(await readDeployHistoryTail(path.join(dir, 'nope.log'))).toBeNull();
    const file = path.join(dir, 'history.log');
    const line = `2026-12-11T09:00:00Z ${SHA_A} chat-service\n`;
    writeFileSync(file, line.repeat(8_000));
    const text = (await readDeployHistoryTail(file)) ?? '';
    expect(text.length).toBeLessThanOrEqual(256 * 1024);
    expect(text.startsWith('2026-12-11T09:00:00Z ')).toBe(true);
  });
});

describe('change correlation', () => {
  it('counts new alerts in the hour before and after each deployment', async () => {
    const at = new Date('2026-12-11T09:00:00.000Z');
    const windows: string[] = [];
    const [row] = await withImpact([{ at, sha: SHA_A, services: [] }], async (from, to) => {
      windows.push(`${from.toISOString()} ${to.toISOString()}`);
      return from < at ? 1 : 7;
    });
    expect(row).toMatchObject({ alertsHourBefore: 1, alertsHourAfter: 7 });
    expect(windows).toEqual([
      '2026-12-11T08:00:00.000Z 2026-12-11T09:00:00.000Z',
      '2026-12-11T09:00:00.000Z 2026-12-11T10:00:00.000Z',
    ]);
  });
});
