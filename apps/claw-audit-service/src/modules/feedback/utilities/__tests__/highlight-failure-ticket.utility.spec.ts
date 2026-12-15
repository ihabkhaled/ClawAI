import {
  HighlightFailureSide,
  type HighlightJobFailedPayload,
  HighlightStage,
} from '@claw/shared-types';

import {
  highlightFailureExternalKey,
  highlightFailureTitle,
  renderHighlightFailureTicket,
} from '../highlight-failure-ticket.utility';

const payload: HighlightJobFailedPayload = {
  jobId: 'job-1',
  userId: 'user-1',
  failureCode: 'HIGHLIGHT_MODEL_QUORUM',
  side: HighlightFailureSide.SYSTEM,
  stage: HighlightStage.JUDGE,
  planSlug: 'pro',
  failureReasons: [
    {
      stage: HighlightStage.JUDGE,
      code: 'HIGHLIGHT_MODEL_REPLY_CUT_OFF',
      side: HighlightFailureSide.SYSTEM,
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
      count: 3,
    },
  ],
  failedAt: '2026-12-15T10:00:00.000Z',
};

describe('highlight failure ticket', () => {
  it('keys the ticket on the job so a redelivered event finds it', () => {
    expect(highlightFailureExternalKey('job-1')).toBe('highlights-generation:job-1');
  });

  it('names the code in the title', () => {
    expect(highlightFailureTitle(payload)).toBe('Highlight job failed: HIGHLIGHT_MODEL_QUORUM');
  });

  it('lists the job, stage, code, side, provider, model and count', () => {
    const body = renderHighlightFailureTicket(payload);
    expect(body).toContain('| Job | job-1 |');
    expect(body).toContain('| Plan | pro |');
    expect(body).toContain('| Failure code | HIGHLIGHT_MODEL_QUORUM |');
    expect(body).toContain(
      '| JUDGE | HIGHLIGHT_MODEL_REPLY_CUT_OFF | SYSTEM | GEMINI | gemini-2.5-flash | 3 |',
    );
  });

  it('says none recorded when there are no reasons, and never lets a value break the table', () => {
    const body = renderHighlightFailureTicket({
      ...payload,
      failureReasons: [],
      failureCode: 'A|B\nC',
    });
    expect(body).toContain('- none recorded');
    expect(body).toContain('| Failure code | A B C |');
  });

  it('contains only the event fields, so no prompt, url, e-mail or key can appear', () => {
    const body = renderHighlightFailureTicket(payload);
    expect(body).not.toMatch(/https?:\/\/|@|sk-|Bearer/u);
  });
});
