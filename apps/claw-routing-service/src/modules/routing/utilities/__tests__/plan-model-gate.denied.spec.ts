import { RoutingMode } from '../../../../generated/prisma';
import { describe, expect, it } from 'vitest';
import { PlanRoutingAccessManager } from '../../managers/plan-routing-access.manager';
import { type RoutingContext, type RoutingDecisionResult } from '../../types/routing.types';
import { applyPlanModelGate, mustHonourPlan } from '../plan-model-gate.utility';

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

describe('AUTO never spends bought credit, in any access mode', () => {
  const cheap = { provider: 'GEMINI', model: 'models/cheap' };
  const modes: Array<[string, string[], boolean, string[] | undefined]> = [
    ['unrestricted', [], true, undefined],
    ['allow-list', ['OPENAI/dear', 'GEMINI/cheap'], false, undefined],
    ['cost-class including the class', [], false, ['ULTRA']],
  ];

  it.each(modes)('%s: AUTO moves off the opened model, a hand pick keeps it', (...row) => {
    const [, allowed, unrestricted, classes] = row;
    const gate = (routingMode: RoutingMode) =>
      applyPlanModelGate(
        { ...decision, routingMode, fallbackChain: [cheap] },
        allowed,
        unrestricted,
        classes,
        () => 'ULTRA',
        [],
        ['OPENAI/dear'],
      );
    expect(gate(RoutingMode.AUTO).decision.selectedModel).toBe('models/cheap');
    expect(gate(RoutingMode.MANUAL_MODEL).decision.selectedModel).toBe('dear');
  });

  it('honours the plan when the only restriction is an opened model', () => {
    const auto = { ...decision, routingMode: RoutingMode.AUTO };
    expect(mustHonourPlan(auto, 'ALLOW_ALL', [], [], ['OPENAI/dear'])).toBe(true);
    expect(mustHonourPlan(auto, 'ALLOW_ALL', [], [], [])).toBe(false);
  });

  it('never offers an opened model as a candidate, on any plan', async () => {
    const access = new PlanRoutingAccessManager();
    const candidates = [{ provider: 'OPENAI', model: 'dear' }, cheap];
    const context = {
      modelAccessAllowAll: true,
      creditUnlockedModels: ['OPENAI/dear'],
    } as unknown as RoutingContext;
    await expect(access.allowedKeys(context, candidates)).resolves.toEqual(
      new Set(['GEMINI/cheap']),
    );
  });
});
