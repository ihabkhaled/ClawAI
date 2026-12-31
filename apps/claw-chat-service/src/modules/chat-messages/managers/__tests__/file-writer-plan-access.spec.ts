import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { BusinessException } from '../../../../common/errors';
import type { FileContentCandidate } from '../../types/file-writer.types';
import { FileGenerationDispatchManager } from '../file-generation-dispatch.manager';

// Routing answers a file request with FILE_GENERATION/auto, which names no model, so its plan gate has nothing to
// check. The writer is chosen here, from the admin's list, and must be on the plan of the user who pays for it.
const OFF_PLAN = { provider: 'ANTHROPIC', model: 'dear-writer' };
const ON_PLAN = { provider: 'GEMINI', model: 'plan-writer' };
const PICK = { provider: 'OPENAI', model: 'picked-writer' };

function setup(admin: FileContentCandidate[], onPlan: string[]) {
  const access = {
    reserveFeature: vi.fn().mockResolvedValue({ allowed: true, reservationId: 'r1' }),
    settleFeature: vi.fn(),
    allowedAutomaticModels: vi.fn(async (_userId: string, models: FileContentCandidate[]) =>
      models.filter(({ model }) => onPlan.includes(model)),
    ),
  };
  const callProvider = vi.fn(async (provider: string, model: string) => ({
    content: 'A packing list: shoes, coat.',
    provider,
    model,
    latencyMs: 1,
    usedFallback: false,
  }));
  const manager = new FileGenerationDispatchManager(
    { log: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as never,
    access as never,
    {
      resolve: vi
        .fn()
        .mockResolvedValue(admin.map(({ provider, model }) => ({ provider, modelAlias: model }))),
    } as never,
    undefined,
    callProvider as never,
    { generate: vi.fn().mockResolvedValue('gen-1') } as never,
  );
  const run = (preferred?: FileContentCandidate) =>
    manager.callFileGenerationService(
      {
        userId: 'u1',
        threadMessages: [{ role: 'USER', content: 'write a pdf packing list' }],
        memories: [],
      } as never,
      Date.now(),
      false,
      undefined,
      preferred === undefined ? undefined : { preferred },
    );
  return { access, callProvider, manager, run };
}

const written = (callProvider: ReturnType<typeof setup>['callProvider']): string[] =>
  callProvider.mock.calls.map(([, model]) => model);

describe('who may write a file on a plan', () => {
  it('passes over a writer the plan does not include', async () => {
    const { callProvider, run, access } = setup([OFF_PLAN, ON_PLAN], [ON_PLAN.model]);

    await run();

    expect(written(callProvider)).toEqual([ON_PLAN.model]);
    expect(access.allowedAutomaticModels).toHaveBeenCalledWith('u1', [OFF_PLAN, ON_PLAN]);
  });

  it('refuses, calls no model and gives the place back when the plan includes none', async () => {
    const { callProvider, run, access } = setup([OFF_PLAN], []);

    await expect(run()).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });

    expect(callProvider).not.toHaveBeenCalled();
    expect(access.settleFeature).toHaveBeenCalledWith('r1', 'RELEASE', expect.anything());
  });

  it('calls no model when the plan cannot be read', async () => {
    const { callProvider, run, access } = setup([ON_PLAN], [ON_PLAN.model]);
    const outage = new BusinessException('down', 'DOWN', HttpStatus.SERVICE_UNAVAILABLE);
    access.allowedAutomaticModels.mockRejectedValue(outage);

    await expect(run()).rejects.toBe(outage);

    expect(callProvider).not.toHaveBeenCalled();
  });

  it('keeps the model the user picked, which the send gate already checked', async () => {
    const { callProvider, run, access } = setup([OFF_PLAN], []);

    await run(PICK);

    expect(written(callProvider)).toEqual([PICK.model]);
    expect(access.allowedAutomaticModels).toHaveBeenCalledWith('u1', [OFF_PLAN]);
  });

  it('offers a file step only the writers on the plan', async () => {
    const { manager } = setup([OFF_PLAN, ON_PLAN], [ON_PLAN.model]);

    await expect(manager.fileWriters('u1')).resolves.toEqual([ON_PLAN]);
    await expect(manager.firstFileWriter('u1')).resolves.toEqual(ON_PLAN);
  });
});
