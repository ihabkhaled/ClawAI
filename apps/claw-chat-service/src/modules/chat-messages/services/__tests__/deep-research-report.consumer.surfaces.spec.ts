import { vi } from 'vitest';

import { DeepResearchSurfaceOutcome } from '../../enums/deep-research-surface-kind.enum';
import { DeepResearchReportConsumer } from '../deep-research-report.consumer';

const event = { jobId: 'j1', ownerId: 'u1', threadId: 't1', assistantMessageId: 'm1' };

function build(outcome: DeepResearchSurfaceOutcome | 'absent') {
  const writer = { handle: vi.fn().mockResolvedValue('written') };
  const surfaces = { handle: vi.fn().mockResolvedValue(outcome) };
  const consumer = new DeepResearchReportConsumer(
    { subscribe: vi.fn() } as never,
    writer as never,
    undefined,
    outcome === 'absent' ? undefined : (surfaces as never),
  );
  return { writer, surfaces, consumer };
}

describe('DeepResearchReportConsumer with Deep research on surfaces', () => {
  it.each([
    DeepResearchSurfaceOutcome.STARTED,
    DeepResearchSurfaceOutcome.ALREADY_DONE,
    DeepResearchSurfaceOutcome.NO_SOURCES,
    DeepResearchSurfaceOutcome.JOB_GONE,
    DeepResearchSurfaceOutcome.RUN_REFUSED,
  ])('leaves the job to its surface (%s): no report is written', async (outcome) => {
    const t = build(outcome);

    await t.consumer.onSourcesReady(event);

    expect(t.surfaces.handle).toHaveBeenCalledWith(event);
    expect(t.writer.handle).not.toHaveBeenCalled();
  });

  it('writes the report of a job that is not a surface job, exactly as normal chat does', async () => {
    const t = build(DeepResearchSurfaceOutcome.NOT_A_SURFACE);

    await t.consumer.onSourcesReady(event);

    expect(t.writer.handle).toHaveBeenCalledWith(event);
  });

  it('writes the report when no surface manager is present', async () => {
    const t = build('absent');

    await t.consumer.onSourcesReady(event);

    expect(t.writer.handle).toHaveBeenCalledWith(event);
  });

  it('lets a failing surface throw so the broker redelivers the event', async () => {
    const t = build(DeepResearchSurfaceOutcome.STARTED);
    t.surfaces.handle.mockRejectedValue(new Error('research-service down'));

    await expect(t.consumer.onSourcesReady(event)).rejects.toThrow('research-service down');
    expect(t.writer.handle).not.toHaveBeenCalled();
  });
});

describe('DeepResearchReportConsumer when another replica runs the surface', () => {
  it('waits and asks again like the report writer does, then throws so the broker redelivers', async () => {
    const t = build(DeepResearchSurfaceOutcome.BUSY);
    const consumer = new DeepResearchReportConsumer(
      { subscribe: vi.fn() } as never,
      t.writer as never,
      { get: () => 0 } as never,
      t.surfaces as never,
    );

    await expect(consumer.onSourcesReady(event)).rejects.toThrow('still being written');
    expect(t.writer.handle).not.toHaveBeenCalled();
  });
});
