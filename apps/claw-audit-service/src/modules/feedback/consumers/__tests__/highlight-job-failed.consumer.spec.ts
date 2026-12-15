import {
  EventPattern,
  FeedbackType,
  HighlightFailureSide,
  type HighlightJobFailedPayload,
  HighlightStage,
} from '@claw/shared-types';

import { HighlightJobFailedConsumer } from '../highlight-job-failed.consumer';

const payload: HighlightJobFailedPayload = {
  jobId: 'job-1',
  userId: 'user-1',
  failureCode: 'HIGHLIGHT_MODEL_QUORUM',
  side: HighlightFailureSide.SYSTEM,
  stage: HighlightStage.JUDGE,
  planSlug: 'pro',
  failureReasons: [],
  failedAt: '2026-12-15T10:00:00.000Z',
};

describe('HighlightJobFailedConsumer', () => {
  it('subscribes to the failure event', async () => {
    const rabbitmq = { subscribe: vi.fn().mockResolvedValue(undefined) };
    const consumer = new HighlightJobFailedConsumer(rabbitmq as never, {} as never);

    await consumer.onModuleInit();

    expect(rabbitmq.subscribe).toHaveBeenCalledWith(
      EventPattern.HIGHLIGHT_JOB_FAILED,
      expect.any(Function),
    );
  });

  it('opens one bug ticket keyed on the job', async () => {
    const feedback = {
      createSystemTicket: vi
        .fn()
        .mockResolvedValue({ id: 't1', ticketNumber: 'FB-1', created: true }),
    };
    const consumer = new HighlightJobFailedConsumer({} as never, feedback as never);

    await consumer.handle(payload);

    expect(feedback.createSystemTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        externalKey: 'highlights-generation:job-1',
        type: FeedbackType.BUG_REPORT,
        title: 'Highlight job failed: HIGHLIGHT_MODEL_QUORUM',
        contentMarkdown: expect.stringContaining('| Job | job-1 |'),
      }),
    );
  });

  it('is idempotent: a redelivery uses the same key and finds the existing ticket', async () => {
    const feedback = {
      createSystemTicket: vi
        .fn()
        .mockResolvedValueOnce({ id: 't1', ticketNumber: 'FB-1', created: true })
        .mockResolvedValueOnce({ id: 't1', ticketNumber: 'FB-1', created: false }),
    };
    const consumer = new HighlightJobFailedConsumer({} as never, feedback as never);

    await consumer.handle(payload);
    await consumer.handle(payload);

    const keys = feedback.createSystemTicket.mock.calls.map((call) => call[0].externalKey);
    expect(keys).toEqual(['highlights-generation:job-1', 'highlights-generation:job-1']);
  });

  it('does not throw when the ticket cannot be opened', async () => {
    const feedback = { createSystemTicket: vi.fn().mockRejectedValue(new Error('mongo down')) };
    const consumer = new HighlightJobFailedConsumer({} as never, feedback as never);

    await expect(consumer.handle(payload)).resolves.toBeUndefined();
  });
});
