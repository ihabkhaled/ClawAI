import { RoutingMode } from '../../../../generated/prisma';
import { describe, expect, it } from 'vitest';
import { PlanRoutingAccessManager } from '../../managers/plan-routing-access.manager';
import { type RoutingContext, type RoutingDecisionResult } from '../../types/routing.types';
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

  it.each([RoutingMode.AUTO, RoutingMode.LOCAL_ONLY])(
    'never honours bought credit on a %s decision',
    (routingMode) => {
      const gate = applyPlanModelGate(
        { ...decision, routingMode },
        [],
        false,
        ['STANDARD'],
        () => 'ULTRA',
        [],
        ['OPENAI/dear'],
      );
      expect(gate.outcome).toBe('unsatisfiable');
    },
  );

  it('never promotes a fallback that only bought credit opens', () => {
    const gate = applyPlanModelGate(
      {
        ...decision,
        routingMode: RoutingMode.MANUAL_MODEL,
        fallbackChain: [{ provider: 'OPENAI', model: 'other-dear' }],
      },
      [],
      false,
      ['STANDARD'],
      () => 'ULTRA',
      [],
      ['OPENAI/dear', 'OPENAI/other-dear'],
    );
    expect(gate.outcome).toBe('allowed');
    expect(gate.decision.fallbackChain).toEqual([]);
  });

  it('keeps a picked model bought credit opens on a class plan, never on an allow-list', () => {
    const gate = (classes: string[] | undefined) =>
      applyPlanModelGate(
        { ...decision, routingMode: RoutingMode.MANUAL_MODEL },
        ['GEMINI/cheap'],
        false,
        classes,
        () => 'ULTRA',
        [],
        ['OPENAI/dear'],
      ).decision.selectedModel;
    expect(gate(['STANDARD'])).toBe('dear');
    expect(gate(undefined)).toBe('models/cheap');
    expect(applyPlanModelGate(decision, [], false, ['STANDARD'], () => 'ULTRA', []).outcome).toBe(
      'unsatisfiable',
    );
  });

  it('is unsatisfiable for the hide-everything key, and offers routing no candidate', async () => {
    expect(applyPlanModelGate(decision, [], true, undefined, undefined, ['*']).outcome).toBe(
      'unsatisfiable',
    );
    const offered = await new PlanRoutingAccessManager().allowedKeys(
      { modelAccessAllowAll: true, deniedModels: ['*'] } as RoutingContext,
      [{ provider: 'GEMINI', model: 'cheap' }],
    );
    expect(offered).toEqual(new Set());
  });

  it('is unsatisfiable when everything is denied, and unchanged with nothing denied', () => {
    expect(
      applyPlanModelGate(decision, [], true, undefined, undefined, ['OPENAI/dear', 'GEMINI/cheap'])
        .outcome,
    ).toBe('unsatisfiable');
    expect(applyPlanModelGate(decision, [], true).outcome).toBe('unrestricted');
  });
});
