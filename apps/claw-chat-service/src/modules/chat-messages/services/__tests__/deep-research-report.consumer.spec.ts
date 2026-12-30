import { EventPattern } from '@claw/shared-types';
import { vi } from 'vitest';

import { sleep } from '../../utilities/deep-research-sleep.utility';
import { DeepResearchReportConsumer } from '../deep-research-report.consumer';

vi.mock('../../utilities/deep-research-sleep.utility', () => ({
  sleep: vi.fn().mockResolvedValue(undefined),
}));

function build() {
  const writer = { handle: vi.fn().mockResolvedValue('written') };
  const rabbit = { subscribe: vi.fn().mockResolvedValue(undefined) };
  return {
    writer,
    rabbit,
    consumer: new DeepResearchReportConsumer(rabbit as never, writer as never),
  };
}

describe('DeepResearchReportConsumer', () => {
  it('subscribes to the sources-ready event', async () => {
    const t = build();
    await t.consumer.onModuleInit();
    expect(t.rabbit.subscribe).toHaveBeenCalledWith(
      EventPattern.RESEARCH_DEEP_JOB_SOURCES_READY,
      expect.any(Function),
    );
  });

  it('also subscribes to the event of a newer price rule, so its queue exists before the first one is sent', async () => {
    const t = build();
    await t.consumer.onModuleInit();
    expect(t.rabbit.subscribe).toHaveBeenCalledWith(
      EventPattern.RESEARCH_DEEP_JOB_PRICED_SOURCES_READY,
      expect.any(Function),
    );
  });

  it('hands that event to the writer as a job that pays for its report', async () => {
    const t = build();
    await t.consumer.onPricedSourcesReady({ jobId: 'j1', ownerId: 'u1', pricePolicyVersion: 2 });
    expect(t.writer.handle).toHaveBeenCalledWith({
      jobId: 'j1',
      ownerId: 'u1',
      threadId: null,
      assistantMessageId: null,
      priced: true,
    });
  });

  it.each([null, { jobId: 7 }])('acks an unreadable event of that kind (%j)', async (event) => {
    const t = build();
    await expect(t.consumer.onPricedSourcesReady(event)).resolves.toBeUndefined();
    expect(t.writer.handle).not.toHaveBeenCalled();
  });

  it('hands a valid event to the writer', async () => {
    const t = build();
    await t.consumer.onSourcesReady({
      jobId: 'j1',
      ownerId: 'u1',
      threadId: 't1',
      assistantMessageId: 'm1',
    });
    expect(t.writer.handle).toHaveBeenCalledWith({
      jobId: 'j1',
      ownerId: 'u1',
      threadId: 't1',
      assistantMessageId: 'm1',
    });
  });

  it('treats a page-started job (no thread, no message) as a message-less write', async () => {
    const t = build();
    await t.consumer.onSourcesReady({ jobId: 'j1', ownerId: 'u1' });
    expect(t.writer.handle).toHaveBeenCalledWith({
      jobId: 'j1',
      ownerId: 'u1',
      threadId: null,
      assistantMessageId: null,
    });
  });

  it.each([
    null,
    'text',
    {},
    { jobId: '', ownerId: 'u' },
    { jobId: 'j', ownerId: 'u'.repeat(500) },
    { jobId: 5, ownerId: 'u' },
  ])('drops an unreadable event without calling the writer (%j)', async (data) => {
    const t = build();
    await t.consumer.onSourcesReady(data);
    expect(t.writer.handle).not.toHaveBeenCalled();
  });

  it('lets a writer failure through so the broker redelivers', async () => {
    const t = build();
    t.writer.handle.mockRejectedValue(new Error('research-service answered 503'));
    await expect(t.consumer.onSourcesReady({ jobId: 'j', ownerId: 'u' })).rejects.toThrow('503');
  });

  describe('a writer that is busy (another replica holds the job)', () => {
    beforeEach(() => vi.mocked(sleep).mockClear());

    it('is not acked as done: it waits and asks again, then writes when the dead writer lock has expired', async () => {
      const t = build();
      t.writer.handle
        .mockResolvedValueOnce('busy')
        .mockResolvedValueOnce('busy')
        .mockResolvedValueOnce('written');

      await expect(
        t.consumer.onSourcesReady({ jobId: 'j1', ownerId: 'u1' }),
      ).resolves.toBeUndefined();

      expect(t.writer.handle).toHaveBeenCalledTimes(3);
      expect(sleep).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledWith(30000);
    });

    it('stops at a live writer finished report (already done), asking no more', async () => {
      const t = build();
      t.writer.handle.mockResolvedValueOnce('busy').mockResolvedValueOnce('already-done');

      await t.consumer.onSourcesReady({ jobId: 'j1', ownerId: 'u1' });

      expect(t.writer.handle).toHaveBeenCalledTimes(2);
    });

    it('is bounded: still busy after the last wait it throws, so the broker retry path keeps the event', async () => {
      const t = build();
      t.writer.handle.mockResolvedValue('busy');

      await expect(t.consumer.onSourcesReady({ jobId: 'j1', ownerId: 'u1' })).rejects.toThrow(
        'still being written',
      );

      expect(t.writer.handle).toHaveBeenCalledTimes(9);
      expect(sleep).toHaveBeenCalledTimes(8);
    });

    it('a repeated event for a finished job is harmless: one call, no wait', async () => {
      const t = build();
      t.writer.handle.mockResolvedValue('already-done');

      await t.consumer.onSourcesReady({ jobId: 'j1', ownerId: 'u1' });

      expect(t.writer.handle).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    });
  });
});

describe('a report that takes longer than a message may be held (30 Dec)', () => {
  it('acks after the hold time while the writer goes on', async () => {
    vi.useFakeTimers();
    try {
      const t = build();
      let finish: (value: string) => void = () => {};
      const writing = new Promise<string>((resolve) => {
        finish = resolve;
      });
      t.writer.handle.mockReturnValue(writing);
      let acked = false;

      const delivery = t.consumer.onSourcesReady({ jobId: 'j1', ownerId: 'u1' }).then(() => {
        acked = true;
      });
      await vi.advanceTimersByTimeAsync(599_000);
      expect(acked).toBe(false);
      await vi.advanceTimersByTimeAsync(2_000);
      await delivery;

      expect(acked).toBe(true);
      finish('written');
      await writing;
    } finally {
      vi.useRealTimers();
    }
  });
});
