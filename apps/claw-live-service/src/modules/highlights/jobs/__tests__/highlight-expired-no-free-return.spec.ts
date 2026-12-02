import { describe, expect, it } from 'vitest';

import {
  highlightAnalysisChargeKey,
  highlightModelRequestId,
  highlightRenderChargeKey,
} from '../../contracts/utilities/highlight-charge-key.utility';
import { HighlightJobStatus, HighlightPauseReason } from '../../../../generated/prisma';
import type { HighlightResumeCheck } from '../types/highlight-resume.types';
import { highlightResumeError } from '../utilities/highlight-resume.utility';

// ADR-249: results that were wiped come back only through a new job, charged like any other.

describe('an expired job cannot be run again', () => {
  const check = (status: HighlightJobStatus): HighlightResumeCheck => ({
    job: {
      status,
      policyVersion: 1,
      pauseReason: HighlightPauseReason.CREDITS,
      approvedMaxMicroUsd: 10n,
      chargedMicroUsd: 1n,
      sourceExpiresAt: new Date(0),
      startedAt: new Date(0),
    } as HighlightResumeCheck['job'],
    body: { policyVersion: 1, approvedMaxMicroUsd: 100 },
    maxApprovedMaxMicroUsd: 1000,
    now: new Date(),
    tokenGateError: null,
  });

  // Every way a job ends. Only an ended job ever has a result deadline.
  it.each([
    HighlightJobStatus.COMPLETED,
    HighlightJobStatus.COMPLETED_PARTIAL,
    HighlightJobStatus.FAILED,
    HighlightJobStatus.CANCELLED,
  ])('refuses to resume a %s job, whatever is approved', (status) => {
    expect(highlightResumeError(check(status))).toBe('HIGHLIGHT_INVALID_STATE');
  });

  it('refuses a pause whose source has expired', () => {
    expect(highlightResumeError(check(HighlightJobStatus.PAUSED_CREDITS))).toBe(
      'HIGHLIGHT_SOURCE_EXPIRED',
    );
  });
});

describe('a new job for the same video is charged from nothing', () => {
  // The meter and the model replay are keyed by these ids. A key shared between two jobs would give
  // the second one the first one's paid work for free.
  it.each([
    ['analysis blocks', (job: string) => highlightAnalysisChargeKey(job, 0, 600)],
    ['picked-model calls', (job: string) => highlightModelRequestId(job, 'clip:1', 0)],
    // A rendition row belongs to one job, so its id does too.
    ['renders', (job: string) => highlightRenderChargeKey(`${job}-rendition`, 1)],
  ])('gives %s a key of its own', (_name, key) => {
    expect(key('first-job')).not.toBe(key('second-job'));
  });
});
