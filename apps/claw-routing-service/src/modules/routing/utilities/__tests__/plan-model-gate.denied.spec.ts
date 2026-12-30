import { describe, expect, it } from 'vitest';
import { type RoutingDecisionResult } from '../../types/routing.types';
import { applyPlanModelGate } from '../plan-model-gate.utility';

const decision = {
  selectedProvider: 'OPENAI',
  selectedModel: 'dear',
  fallbackChain: [{ provider: 'GEMINI', model: 'models/cheap' }],
} as RoutingDecisionResult;

describe('plan gate with models the plan cannot afford', () => {
  it('promotes the fallback, even on an unrestricted plan', () => {
    const gate = applyPlanModelGate(decision, [], true, undefined, undefined, ['OPENAI/dear']);
    expect(gate.outcome).toBe('promoted');
    expect(gate.decision.selectedModel).toBe('models/cheap');
  });

  it('drops a denied model a class plan would otherwise grant', () => {
    const gate = applyPlanModelGate(decision, [], false, ['STANDARD'], () => 'STANDARD', [
      'GEMINI/cheap',
    ]);
    expect(gate.outcome).toBe('allowed');
    expect(gate.decision.fallbackChain).toEqual([]);
  });

  it('is unsatisfiable when everything is denied, and unchanged with nothing denied', () => {
    expect(
      applyPlanModelGate(decision, [], true, undefined, undefined, ['OPENAI/dear', 'GEMINI/cheap'])
        .outcome,
    ).toBe('unsatisfiable');
    expect(applyPlanModelGate(decision, [], true).outcome).toBe('unrestricted');
  });
});
