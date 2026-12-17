import { describe, expect, it } from 'vitest';

import { DeepResearchSurfaceKind as Kind } from '../../enums/deep-research-surface-kind.enum';
import { surfaceRunModels } from '../deep-research-surface-models.utility';

const A = { provider: 'GEMINI', model: 'a' };
const B = { provider: 'OPENAI', model: 'b' };
const picked = { requestedProvider: 'GEMINI', requestedModel: 'a' };

describe('surfaceRunModels', () => {
  it('lists every lane of a compare, with its judge and critic', () => {
    expect(
      surfaceRunModels(Kind.COMPARE, {
        models: [A, B],
        judgeEnabled: true,
        judgeModel: 'OPENAI:judge',
        criticEnabled: true,
        criticModel: 'GEMINI:critic',
      }),
    ).toEqual([
      A,
      B,
      { provider: 'OPENAI', model: 'judge' },
      { provider: 'GEMINI', model: 'critic' },
    ]);
  });

  it('ignores a judge that is switched off, and local models', () => {
    expect(
      surfaceRunModels(Kind.COMPARE, {
        models: [A, { provider: 'local-ollama', model: 'gemma' }],
        judgeEnabled: false,
        judgeModel: 'OPENAI:judge',
      }),
    ).toEqual([A]);
  });

  it('counts every step of an escalation chain', () => {
    expect(surfaceRunModels(Kind.ESCALATION, { chain: [A, B, A] })).toEqual([A, B, A]);
  });

  it('counts a picked model once per stage of a template pipeline', () => {
    expect(
      surfaceRunModels(Kind.PIPELINE, { template: 'analyze-reason-format', ...picked }),
    ).toEqual([A, A, A]);
  });

  it('counts candidates, sub-tasks and checks', () => {
    expect(surfaceRunModels(Kind.BEST_OF_N, { n: 4, ...picked })).toHaveLength(4);
    expect(surfaceRunModels(Kind.DECOMPOSE, { maxSubTasks: 3, ...picked })).toHaveLength(4);
    expect(surfaceRunModels(Kind.VERIFY, picked)).toHaveLength(2);
    expect(surfaceRunModels(Kind.REPAIR, { targetProvider: 'GEMINI', targetModel: 'a' })).toEqual([
      A,
    ]);
  });

  it('counts nothing for runs the router decides (AUTO)', () => {
    expect(
      surfaceRunModels(Kind.COST_ENSEMBLE, { requestedProvider: 'GEMINI', requestedModel: 'AUTO' }),
    ).toEqual([]);
  });
});
