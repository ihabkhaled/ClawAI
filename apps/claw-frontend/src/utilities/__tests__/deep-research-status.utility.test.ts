import { describe, expect, it } from 'vitest';

import {
  DEEP_RESEARCH_PAUSE_SLACK_MS,
  DEEP_RESEARCH_PAUSED_POLL_MS,
  DEEP_RESEARCH_POLL_CEILING_MS,
  DEEP_RESEARCH_POLL_MS,
} from '@/constants/deep-research.constants';
import { DeepResearchJobStatus, DeepResearchPauseReason } from '@/enums/deep-research.enum';
import {
  deepJobPollDelayMs,
  deepPauseReasonKey,
  deepStatusBadgeVariant,
  deepStatusLabelKey,
  isDeepJobOver,
} from '@/utilities/deep-research-status.utility';

const HOUR = 60 * 60 * 1000;
const createdAt = '2026-12-17T00:00:00.000Z';
const created = Date.parse(createdAt);
const job = (status: string, deadlineAt?: string | null) => ({
  status,
  createdAt,
  finishedAt: null,
  ...(deadlineAt === undefined ? {} : { pause: { deadlineAt } }),
});
const at = (hours: number): string => new Date(created + hours * HOUR).toISOString();

describe('how often a job is asked about', () => {
  it.each(['QUEUED', 'RUNNING', 'WRITING', 'EXTENDING'])('%s: often, for a day', (status) => {
    expect(deepJobPollDelayMs(job(status), created + HOUR)).toBe(DEEP_RESEARCH_POLL_MS);
    expect(deepJobPollDelayMs(job(status), created + 26 * HOUR)).toBe(false);
  });

  it.each(['COMPLETED', 'COMPLETED_PARTIAL', 'CANCELLED', 'FAILED'])('%s: never', (status) => {
    expect(deepJobPollDelayMs(job(status, at(48)), created + HOUR)).toBe(false);
  });

  it.each(['PAUSED_BUDGET', 'PAUSED_OWNER', 'WAITING_REMOTE'])(
    '%s: slowly, until the deadline plus an hour',
    (status) => {
      const waiting = job(status, at(48));
      const end = Date.parse(at(48)) + DEEP_RESEARCH_PAUSE_SLACK_MS;
      expect(deepJobPollDelayMs(waiting, end - 1000)).toBe(DEEP_RESEARCH_PAUSED_POLL_MS);
      expect(deepJobPollDelayMs(waiting, end)).toBe(false);
    },
  );

  it('keeps asking about a job that went on after a pause past its first day', () => {
    const resumed = job(DeepResearchJobStatus.RUNNING, at(30));
    expect(deepJobPollDelayMs(resumed, created + 40 * HOUR)).toBe(DEEP_RESEARCH_POLL_MS);
    expect(deepJobPollDelayMs(resumed, created + 56 * HOUR)).toBe(false);
  });

  it('never ends the bound before a normal job would, whatever deadline is sent', () => {
    for (const deadline of [at(1), 'not a date', '', null]) {
      expect(deepJobPollDelayMs(job('PAUSED_BUDGET', deadline), created + 20 * HOUR)).toBe(
        DEEP_RESEARCH_PAUSED_POLL_MS,
      );
      expect(deepJobPollDelayMs(job('PAUSED_BUDGET', deadline), created + 26 * HOUR)).toBe(false);
    }
  });

  it.each(['PAUSED_BUDGET', 'RUNNING', 'REVIEWING'])(
    '%s: stops seven days after it was created, however far the deadline is',
    (status) => {
      const far = job(status, '9999-12-31T00:00:00.000Z');
      const end = created + DEEP_RESEARCH_POLL_CEILING_MS;
      expect(deepJobPollDelayMs(far, end - 1000)).not.toBe(false);
      expect(deepJobPollDelayMs(far, end)).toBe(false);
    },
  );

  it('stops for a job with no readable start', () => {
    expect(deepJobPollDelayMs({ status: 'RUNNING', createdAt: 'x' }, created)).toBe(false);
  });
});

describe('a status this build does not know', () => {
  it('is still going until the server says when it finished', () => {
    expect(isDeepJobOver(job('REVIEWING'))).toBe(false);
    expect(deepJobPollDelayMs(job('REVIEWING'), created + HOUR)).toBe(DEEP_RESEARCH_POLL_MS);
    expect(isDeepJobOver({ status: 'REVIEWING', finishedAt: at(1) })).toBe(true);
    // A known live status is not ended by a stray finish time.
    expect(isDeepJobOver({ status: 'RUNNING', finishedAt: at(1) })).toBe(false);
  });

  it('reads as "Working", never as a missing key', () => {
    expect(deepStatusLabelKey('REVIEWING')).toBe('deepResearchJobs.status.working');
    expect(deepStatusBadgeVariant('REVIEWING')).toBe('info');
    expect(deepStatusLabelKey('toString')).toBe('deepResearchJobs.status.working');
  });
});

describe('the pause reason line', () => {
  it.each([
    [DeepResearchPauseReason.BUDGET_REACHED, 'budget'],
    [DeepResearchPauseReason.OWNER, 'owner'],
    [DeepResearchPauseReason.CONSENT, 'consent'],
    [DeepResearchPauseReason.PROVIDER_OUTAGE, 'outage'],
    [DeepResearchPauseReason.BUSY, 'busy'],
  ])('%s has its words while waiting', (reason, word) => {
    expect(deepPauseReasonKey({ status: 'PAUSED_BUDGET', pause: { reason } })).toBe(
      `deepResearchJobs.pause.${word}`,
    );
  });

  it('reads "Working" for a reason it does not know', () => {
    expect(deepPauseReasonKey({ status: 'PAUSED_BUDGET', pause: { reason: 'constructor' } })).toBe(
      'deepResearchJobs.status.working',
    );
  });

  it('says nothing with no pause, no reason, or a job that is not waiting', () => {
    expect(deepPauseReasonKey({ status: 'PAUSED_OWNER' })).toBe(null);
    expect(deepPauseReasonKey({ status: 'PAUSED_OWNER', pause: null })).toBe(null);
    expect(deepPauseReasonKey({ status: 'PAUSED_OWNER', pause: {} })).toBe(null);
    expect(deepPauseReasonKey({ status: 'RUNNING', pause: { reason: 'OWNER' } })).toBe(null);
  });
});
