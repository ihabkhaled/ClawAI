import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE } from '../../constants/deep-research.constants';
import { DeepResearchModelWarning } from '../../enums/deep-research-state.enum';
import { DeepResearchSurfaceKind } from '../../enums/deep-research-surface-kind.enum';
import { surfaceRunModels } from '../../utilities/deep-research-surface-models.utility';
import { DeepResearchSurfacePreflightManager } from '../deep-research-surface-preflight.manager';

const STRONG = { provider: 'GEMINI', model: 'strong' };
const WEAK = { provider: 'OPENAI', model: 'weak' };
const found = (model: { provider: string; model: string }, over: Record<string, unknown> = {}) => ({
  ...model,
  contextWindowTokens: 1_000_000,
  maxOutputTokens: 64_000,
  warnings: [],
  estimatedTokens: 100_000,
  remainingTokens: 1_000_000,
  fits: true,
  ...over,
});

describe('DeepResearchSurfacePreflightManager', () => {
  const single = { check: vi.fn(), assertCanWrite: vi.fn() };
  const setRemaining = (remainingTokens: number | null): void => {
    const answer = async (_user: string, provider: string, model: string) =>
      found({ provider, model }, { remainingTokens });
    single.check.mockImplementation(answer);
    single.assertCanWrite.mockImplementation(answer);
  };
  let manager: DeepResearchSurfacePreflightManager;

  beforeEach(() => {
    vi.clearAllMocks();
    const by = (model: { provider: string; model: string }) =>
      model.model === 'weak'
        ? found(WEAK, {
            warnings: [DeepResearchModelWarning.SMALL_OUTPUT],
            contextWindowTokens: 8_000,
          })
        : found(STRONG);
    single.check.mockImplementation(async (_user: string, provider: string, model: string) =>
      by({ provider, model }),
    );
    single.assertCanWrite.mockImplementation(
      async (_user: string, provider: string, model: string) => by({ provider, model }),
    );
    manager = new DeepResearchSurfacePreflightManager(single as never);
  });

  it('names each weak model of a compare with one strong and one weak model', async () => {
    const result = await manager.check('u1', [STRONG, WEAK]);

    expect(result.models.map((entry) => [entry.model, entry.warnings])).toEqual([
      ['strong', []],
      ['weak', [DeepResearchModelWarning.SMALL_OUTPUT]],
    ]);
    expect(result.fits).toBe(true);
  });

  it('adds up the models: a sum over the limit is refused although each single one fits', async () => {
    setRemaining(150_000);

    await expect(manager.assertCanRun('u1', [STRONG, WEAK])).rejects.toMatchObject({
      code: DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
      response: {
        details: expect.objectContaining({ estimatedTokens: 200_000, remainingTokens: 150_000 }),
      },
    });
    // each one alone is fine
    await expect(manager.assertCanRun('u1', [STRONG])).resolves.toMatchObject({ fits: true });
  });

  it('counts a model once per run: the worst case of a chain or pipeline is every step', async () => {
    setRemaining(250_000);

    const result = await manager.check('u1', [STRONG, STRONG, STRONG]);

    expect(result.models).toHaveLength(1);
    expect(result.models[0]).toMatchObject({ runs: 3, estimatedTokens: 300_000 });
    expect(result.fits).toBe(false);
    await expect(manager.assertCanRun('u1', [STRONG, STRONG, STRONG])).rejects.toMatchObject({
      code: DEEP_RESEARCH_ALLOWANCE_TOO_SMALL_CODE,
    });
  });

  it('lets a plan with no token limit through', async () => {
    setRemaining(null);

    await expect(manager.assertCanRun('u1', [STRONG, WEAK, STRONG])).resolves.toMatchObject({
      fits: true,
    });
  });

  it('refuses before anything when one model is not usable', async () => {
    single.assertCanWrite.mockImplementation(
      async (_user: string, _provider: string, model: string) => {
        if (model === 'weak') {
          throw Object.assign(new Error('not offered'), {
            code: 'DEEP_RESEARCH_MODEL_NOT_ALLOWED',
          });
        }
        return found(STRONG);
      },
    );

    await expect(manager.assertCanRun('u1', [STRONG, WEAK])).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_MODEL_NOT_ALLOWED',
    });
  });

  it('checks a pipeline with Deep research in step 2 over every stage model, with the usual admission', async () => {
    const request = {
      template: 'custom',
      researchMode: 'NONE',
      customStages: [
        { name: 'a', instruction: 'x', model: 'GEMINI:strong', researchMode: 'NONE' },
        { name: 'b', instruction: 'y', model: 'OPENAI:weak', researchMode: 'DEEP_RESEARCH' },
        { name: 'c', instruction: 'z', model: 'GEMINI:strong' },
      ],
    };

    const runs = surfaceRunModels(DeepResearchSurfaceKind.PIPELINE, request);
    expect(runs).toEqual([STRONG, WEAK, STRONG]);

    const result = await manager.assertCanRun('u1', runs);
    expect(result.models.map((entry) => [entry.model, entry.runs])).toEqual([
      ['strong', 2],
      ['weak', 1],
    ]);
  });
});
