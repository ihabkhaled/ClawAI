import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';

import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { GenerationActiveCapService } from '../generation-active-cap.service';

async function setup(statuses: Record<string, string | Error>, cap?: number) {
  const settings = await createLoadedSettingsReader(async () =>
    cap === undefined ? [] : [storedRow('threads.maxActiveGenerationsPerOwner', String(cap), 2)],
  );
  const jobs = Object.keys(statuses).map((jobId, index) => ({
    publicationId: `pub-${String(index)}`,
    jobId,
  }));
  const publications = { findDraftJobs: vi.fn().mockResolvedValue(jobs) };
  const generation = {
    getPrivateState: vi.fn().mockImplementation(async (jobId: string) => {
      const status = statuses[jobId];
      if (status instanceof Error) throw status;
      return { status };
    }),
  };
  return {
    service: new GenerationActiveCapService(publications as never, generation as never, settings),
    publications,
    generation,
  };
}

describe('GenerationActiveCapService (D-06)', () => {
  it('lets an owner with no drafts start and asks the generation service nothing', async () => {
    const { service, generation, publications } = await setup({});

    await expect(service.assertBelowCap('owner-1')).resolves.toBeUndefined();
    expect(publications.findDraftJobs).toHaveBeenCalledWith('owner-1', 25);
    expect(generation.getPrivateState).not.toHaveBeenCalled();
  });

  it('does not look at job states while the owner has fewer drafts than the cap', async () => {
    const { service, generation } = await setup({ a: 'RUNNING', b: 'QUEUED' });

    await expect(service.assertBelowCap('owner-1')).resolves.toBeUndefined();
    expect(generation.getPrivateState).not.toHaveBeenCalled();
  });

  it('refuses with a coded 429 when three generations are queued or running', async () => {
    const { service } = await setup({ a: 'RUNNING', b: 'QUEUED', c: 'RUNNING' });

    const outcome = service.assertBelowCap('owner-1');

    await expect(outcome).rejects.toMatchObject({
      status: 429,
      response: {
        code: 'THREAD_GENERATION_TOO_MANY_ACTIVE',
        statusCode: 429,
        limit: 3,
        active: 3,
      },
    });
    await expect(outcome).rejects.toThrow(/Wait for one to finish, or cancel one/u);
  });

  it('does not count failed, cancelled, finished or waiting-for-review generations', async () => {
    const { service } = await setup({
      a: 'FAILED',
      b: 'CANCELLED',
      c: 'WAITING_FOR_REVIEW',
      d: 'COMPLETED',
      e: 'RUNNING',
    });

    await expect(service.assertBelowCap('owner-1')).resolves.toBeUndefined();
  });

  it('counts only the active ones among many drafts', async () => {
    const { service } = await setup({
      a: 'FAILED',
      b: 'RUNNING',
      c: 'FAILED',
      d: 'QUEUED',
      e: 'RUNNING',
    });

    await expect(service.assertBelowCap('owner-1')).rejects.toMatchObject({ status: 429 });
  });

  it('treats a job the generation service no longer has as not running', async () => {
    const { service } = await setup({
      a: new NotFoundException('gone'),
      b: 'RUNNING',
      c: 'RUNNING',
    });

    await expect(service.assertBelowCap('owner-1')).resolves.toBeUndefined();
  });

  it('fails closed when the generation service cannot answer, instead of guessing', async () => {
    const { service } = await setup({
      a: new ServiceUnavailableException('down'),
      b: 'RUNNING',
      c: 'RUNNING',
    });

    await expect(service.assertBelowCap('owner-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('refuses at the cap an admin set: lowered to 2, two running generations are enough', async () => {
    const { service } = await setup({ a: 'RUNNING', b: 'QUEUED' }, 2);

    await expect(service.assertBelowCap('owner-1')).rejects.toMatchObject({
      status: 429,
      response: { code: 'THREAD_GENERATION_TOO_MANY_ACTIVE', limit: 2, active: 2 },
    });
  });

  it('lets a higher cap through: raised to 5, three running generations are allowed and need no state read', async () => {
    const { service, generation } = await setup({ a: 'RUNNING', b: 'QUEUED', c: 'RUNNING' }, 5);

    await expect(service.assertBelowCap('owner-1')).resolves.toBeUndefined();
    expect(generation.getPrivateState).not.toHaveBeenCalled();
  });

  it('refuses at a raised cap too: five running generations stop a cap of 5', async () => {
    const { service } = await setup(
      { a: 'RUNNING', b: 'QUEUED', c: 'RUNNING', d: 'RUNNING', e: 'QUEUED' },
      5,
    );

    await expect(service.assertBelowCap('owner-1')).rejects.toMatchObject({
      response: { limit: 5, active: 5 },
    });
  });

  it('serves the old cap of 3 when the registry holds no row', async () => {
    const { service } = await setup({ a: 'RUNNING', b: 'QUEUED', c: 'RUNNING' });

    await expect(service.assertBelowCap('owner-1')).rejects.toMatchObject({
      response: { limit: 3 },
    });
  });

  it('asks about each draft once, all at the same time', async () => {
    const { service, generation } = await setup({
      a: 'FAILED',
      b: 'FAILED',
      c: 'FAILED',
      d: 'FAILED',
    });
    let running = 0;
    let mostAtOnce = 0;
    generation.getPrivateState.mockImplementation(async () => {
      running += 1;
      mostAtOnce = Math.max(mostAtOnce, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return { status: 'FAILED' };
    });

    await service.assertBelowCap('owner-1');

    expect(generation.getPrivateState).toHaveBeenCalledTimes(4);
    expect(mostAtOnce).toBe(4);
  });
});
