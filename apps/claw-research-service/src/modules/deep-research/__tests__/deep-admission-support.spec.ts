import { DeepJobAuditEvent } from '../enums/deep-job-audit-event.enum';
import { validateValue } from '@claw/shared-settings';
import { describe, expect, it, vi } from 'vitest';

import { ResearchJobStatus } from '../../../generated/prisma';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { DeepJobEventsService } from '../services/deep-job-events.service';
import { DeepAdmissionLimitsService } from '../services/deep-admission-limits.service';
import { DeepJobWorkerManager } from '../managers/deep-job-worker.manager';
import {
  DEFAULT_DEEP_ADMISSION_LIMITS,
  readDeepAdmissionLimits,
} from '../utilities/deep-admission-limits.utility';
import { queuePositionOf, toJobView } from '../utilities/deep-job-view.utility';
import { makeHarness, makeJob } from './deep-research-harness';

const { settings } = researchSettingsRegistry;

describe('the admission numbers are registry settings', () => {
  it('seeds the owner defaults: retention 90 days, 20 starts a day, both job sizes', () => {
    expect(readDeepAdmissionLimits(undefined)).toEqual(DEFAULT_DEEP_ADMISSION_LIMITS);
    expect(settings.retentionDays.default).toBe(90);
    expect(settings.startsPerUserPerDay.default).toBe(20);
    expect(DEFAULT_DEEP_ADMISSION_LIMITS.large.maxPages).toBeGreaterThan(
      DEFAULT_DEEP_ADMISSION_LIMITS.standard.maxPages,
    );
  });

  it('has ONE number per size: the plan targets, and the pages are the discovery keys', () => {
    expect(DEFAULT_DEEP_ADMISSION_LIMITS.standard).toEqual({
      maxQueries: 300,
      maxPages: 500,
      maxMinutes: 30,
    });
    expect(DEFAULT_DEEP_ADMISSION_LIMITS.large).toEqual({
      maxQueries: 600,
      maxPages: 1500,
      maxMinutes: 90,
    });
    expect(DEFAULT_DEEP_ADMISSION_LIMITS.standard.maxPages).toBe(
      settings.discoveryStandardMaxPages.default,
    );
    expect(Object.keys(settings)).not.toContain('standardMaxPages');
    expect(Object.keys(settings)).not.toContain('largeMaxPages');
    expect(settings.notesPagesStandard.default).toBe(160);
    expect(settings.notesPagesLarge.default).toBe(300);
    expect(settings.evidenceMaxSources.default).toBeLessThanOrEqual(120);
    expect(settings.evidenceMaxSources.default).toBeGreaterThanOrEqual(40);
  });

  it('keeps every default inside its own bounds and describes itself in plain words', () => {
    for (const definition of Object.values({
      a: settings.standardMaxQueries,
      c: settings.standardMaxMinutes,
      d: settings.largeMaxQueries,
      f: settings.largeMaxMinutes,
      g: settings.startsPerUserPerDay,
      h: settings.retentionDays,
      i: settings.allowanceTimeoutMs,
      j: settings.settlementRetrySeconds,
      k: settings.settlementBatch,
      l: settings.admissionStaleSeconds,
    })) {
      expect(validateValue(definition, definition.default).ok).toBe(true);
      expect(definition.key.startsWith('research.deepAdmission.')).toBe(true);
      expect(definition.description.length).toBeGreaterThan(40);
      expect(definition.description.length).toBeLessThanOrEqual(500);
    }
  });

  it('refuses a retention under a week or over a year, and a start limit of 0', () => {
    expect(validateValue(settings.retentionDays, 6).ok).toBe(false);
    expect(validateValue(settings.retentionDays, 366).ok).toBe(false);
    expect(validateValue(settings.startsPerUserPerDay, 0).ok).toBe(false);
  });

  it('reads an edited value, and falls back to the default for a value outside its bounds', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      storedRow('research.deepAdmission.retentionDays', '30'),
      storedRow('research.deepAdmission.startsPerUserPerDay', '9999'),
    ]);
    const limits = readDeepAdmissionLimits(reader);
    expect(limits.retentionDays).toBe(30);
    expect(limits.startsPerUserPerDay).toBe(20);
    expect(new DeepAdmissionLimitsService(reader).current().retentionDays).toBe(30);
  });
});

describe('the retention sweep', () => {
  const day = 24 * 60 * 60 * 1000;

  it('empties finished jobs older than the retention setting, 90 days by default', async () => {
    const harness = makeHarness();
    const emptyExpired = vi.fn(async () => 0);
    Object.assign(harness.store, {
      emptyExpired,
      stampReportExpiry: async () => 0,
      deleteSettledOfGoneAccounts: async () => 0,
    });
    const worker = new DeepJobWorkerManager(
      harness.store as never,
      { current: async () => ({ settings: harness.state.settings, plans: [] }) } as never,
      {
        current: async () => ({ settings: { unitCosts: harness.state.prices }, plans: [] }),
      } as never,
      harness.slices,
      harness.finalizer,
      { sweep: async () => {} } as never,
      undefined,
      new DeepAdmissionLimitsService(),
    );

    const before = Date.now();
    await worker.sweep();

    const cutoff = (emptyExpired.mock.calls[0] as unknown as [Date])[0].getTime();
    expect(before - cutoff).toBeGreaterThanOrEqual(90 * day - 1000);
    expect(before - cutoff).toBeLessThan(90 * day + 5000);
  });

  it('follows an edited retention', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      storedRow('research.deepAdmission.retentionDays', '14'),
    ]);
    const harness = makeHarness();
    const emptyExpired = vi.fn(async () => 0);
    Object.assign(harness.store, {
      emptyExpired,
      stampReportExpiry: async () => 0,
      deleteSettledOfGoneAccounts: async () => 0,
    });
    const worker = new DeepJobWorkerManager(
      harness.store as never,
      { current: async () => ({ settings: harness.state.settings, plans: [] }) } as never,
      {
        current: async () => ({ settings: { unitCosts: harness.state.prices }, plans: [] }),
      } as never,
      harness.slices,
      harness.finalizer,
      { sweep: async () => {} } as never,
      undefined,
      new DeepAdmissionLimitsService(reader),
    );

    const before = Date.now();
    await worker.sweep();

    const cutoff = (emptyExpired.mock.calls[0] as unknown as [Date])[0].getTime();
    expect(Math.round((before - cutoff) / day)).toBe(14);
  });
});

describe('the notice before a report is deleted', () => {
  const build = async (days: string | null, sent: (id: string) => boolean) => {
    const harness = makeHarness();
    const store = {
      emptyExpired: async () => 0,
      stampReportExpiry: async () => 0,
      deleteSettledOfGoneAccounts: async () => 0,
      listExpiring: vi.fn(async () => [makeJob({ id: 'a' }), makeJob({ id: 'b' })]),
      markExpiryNotice: vi.fn(async () => {}),
    };
    Object.assign(harness.store, store);
    const reader = await createLoadedSettingsReader(async () =>
      days === null ? [] : [storedRow('research.deepAdmission.expiryNoticeDays', days)],
    );
    const notices = { notifyExpiring: vi.fn(async (job: { id: string }) => sent(job.id)) };
    const worker = new DeepJobWorkerManager(
      harness.store as never,
      {} as never,
      {} as never,
      harness.slices,
      harness.finalizer,
      { sweep: async () => {} } as never,
      undefined,
      new DeepAdmissionLimitsService(reader),
      undefined,
      undefined,
      undefined,
      notices as never,
    );
    return { worker, store, notices };
  };

  it('tells nobody by default', async () => {
    const { worker, store, notices } = await build(null, () => true);
    await worker.sweep();
    expect(store.listExpiring).not.toHaveBeenCalled();
    expect(notices.notifyExpiring).not.toHaveBeenCalled();
  });

  it('looks that many days ahead and marks only the owners who were told', async () => {
    const { worker, store, notices } = await build('3', (id) => id === 'b');
    await worker.sweep();
    const [from, until] = store.listExpiring.mock.calls[0] as unknown as [Date, Date];
    expect(until.getTime() - from.getTime()).toBe(3 * 24 * 60 * 60 * 1000);
    expect(notices.notifyExpiring).toHaveBeenCalledTimes(2);
    expect(store.markExpiryNotice.mock.calls.map((call) => (call as unknown[])[0])).toEqual(['b']);
  });
});

describe('the queue in the job view', () => {
  it('gives 1 to the next job and null to a job that is not waiting', () => {
    expect(queuePositionOf(['a', 'b', 'c'], 'a')).toBe(1);
    expect(queuePositionOf(['a', 'b', 'c'], 'c')).toBe(3);
    expect(queuePositionOf(['a'], 'zzz')).toBeNull();
  });

  it('shows the position only while the job is QUEUED', () => {
    const now = new Date();
    expect(toJobView(makeJob({ status: ResearchJobStatus.QUEUED }), now, 2).queuePosition).toBe(2);
    expect(
      toJobView(makeJob({ status: ResearchJobStatus.RUNNING }), now, 2).queuePosition,
    ).toBeNull();
  });

  it('counts WRITING as an active job', () => {
    const view = toJobView(
      makeJob({ status: ResearchJobStatus.WRITING, leaseToken: null, nextRunAt: new Date(10_000) }),
      new Date(0),
    );
    expect(view.status).toBe('WRITING');
    expect(view.waitingUntil).not.toBeNull();
  });
});

describe('what a job writes to the bus', () => {
  const publishConfirmed = vi.fn(async () => true);
  const events = new DeepJobEventsService({ publishConfirmed } as never);
  const job = makeJob({
    status: ResearchJobStatus.COMPLETED,
    topic: 'a private topic about a named person',
    pagesRead: 9,
    sourcesFound: 12,
    finishedAt: new Date(0),
  });

  it('writes the end as one audit line with ids and counters, never the topic or the questions', () => {
    events.finished(job);

    const [pattern, payload] = publishConfirmed.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ];
    expect(pattern).toBe('audit.event');
    expect(payload).toMatchObject({
      resourceId: 'job-1',
      userId: 'user-1',
      resource: 'deep_research_job',
      details: { event: 'finish', status: 'COMPLETED', pagesRead: 9, sources: 12 },
    });
    expect(JSON.stringify(payload)).not.toContain('private topic');
  });

  it('audits start, charge and refund with the price and no text', () => {
    publishConfirmed.mockClear();
    for (const event of [
      DeepJobAuditEvent.START,
      DeepJobAuditEvent.CHARGE,
      DeepJobAuditEvent.REFUND,
    ]) {
      events.audit(job, event);
    }
    const payloads = publishConfirmed.mock.calls.map(
      (call) => (call as unknown as [string, Record<string, unknown>])[1],
    );
    expect(payloads.map((payload) => (payload['details'] as { event: string }).event)).toEqual([
      'start',
      'charge',
      'refund',
    ]);
    expect(JSON.stringify(payloads)).not.toContain('private topic');
  });

  it('never throws when the bus is down', async () => {
    const broken = new DeepJobEventsService({
      publishConfirmed: vi.fn(async () => {
        throw new Error('bus down');
      }),
    } as never);
    expect(() => broken.finished(job)).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
});
