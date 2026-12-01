import type { HighlightPolicySettings } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import {
  highlightResultRetentionHours,
  highlightResultsExpireAt,
  isHighlightResultsExpired,
} from '../utilities/highlight-result-retention.utility';

// Owner requirement (2026-12-01, ADR-249): results can be downloaded for 2 hours after the job
// finishes, then they are wiped, and getting them again takes a new job and a new charge.

const FINISHED = new Date('2026-12-01T10:00:00.000Z');
const DEADLINE = new Date('2026-12-01T12:00:00.000Z');
const ms = (offset: number): Date => new Date(DEADLINE.getTime() + offset);
const policy = (extra: Partial<HighlightPolicySettings>): HighlightPolicySettings =>
  extra as HighlightPolicySettings;

describe('the result download time', () => {
  it('is 2 hours when the policy version says nothing', () => {
    expect(highlightResultRetentionHours(policy({}))).toBe(2);
    expect(highlightResultRetentionHours(null)).toBe(2);
  });

  it('is the policy version value when it has one, whatever the old clip days say', () => {
    expect(
      highlightResultRetentionHours(policy({ resultRetentionHours: 5, clipRetentionDays: 7 })),
    ).toBe(5);
  });

  it('ends exactly that many hours after the job finished', () => {
    expect(highlightResultsExpireAt(FINISHED, 2)).toEqual(DEADLINE);
  });
});

describe('when results are expired', () => {
  const job = { clipsExpireAt: DEADLINE, resultsWipedAt: null };

  it('is not one millisecond before the deadline', () => {
    expect(isHighlightResultsExpired(job, ms(-1))).toBe(false);
  });

  it('is at the deadline itself and after it, wiped or not', () => {
    expect(isHighlightResultsExpired(job, ms(0))).toBe(true);
    expect(isHighlightResultsExpired(job, ms(1))).toBe(true);
  });

  it('is for good once wiped, even with a clock that is behind', () => {
    expect(isHighlightResultsExpired({ ...job, resultsWipedAt: ms(1) }, ms(-60_000))).toBe(true);
  });

  it('never is for a job that has not finished', () => {
    expect(isHighlightResultsExpired({ clipsExpireAt: null, resultsWipedAt: null }, ms(0))).toBe(
      false,
    );
  });

  it('keeps the original deadline of a job that finished before this rule', () => {
    const old = { clipsExpireAt: new Date('2026-12-08T10:00:00.000Z'), resultsWipedAt: null };
    expect(isHighlightResultsExpired(old, ms(60 * 60_000))).toBe(false);
  });
});
