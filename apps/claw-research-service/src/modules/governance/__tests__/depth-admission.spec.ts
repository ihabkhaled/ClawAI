import { ResearchDepthLimitReason } from '../enums/research-depth-limit-reason.enum';
import { decideDepthCap, decideWithUsage } from '../utilities/depth-admission.utility';
import type { PlanDepthFacts, PlanLimit } from '../types/research-governance.types';

const limit = (patch: Partial<PlanLimit> = {}): PlanLimit => ({
  planSlug: 'pro',
  maxDepth: 4,
  monthlyDeepRuns: 2,
  monthlyBudgetMicroUsd: null,
  monthlyMediaMinutes: 0,
  ...patch,
});

const facts = (patch: Partial<PlanDepthFacts> = {}): PlanDepthFacts => ({
  readable: true,
  isAdmin: false,
  planSlug: 'pro',
  limit: limit(),
  ...patch,
});

const config = { level5Enabled: false, fallbackMaxDepth: 3 };
const idle = { deepRuns: 0, spentMicroUsd: 0, heldMicroUsd: 0 };

describe('decideDepthCap (plan caps before any budget)', () => {
  it('keeps a depth inside the plan cap', () => {
    expect(decideDepthCap(3, facts(), config)).toEqual({ depth: 3, reason: null });
  });

  it('lowers a depth above the plan cap', () => {
    expect(decideDepthCap(5, facts({ limit: limit({ maxDepth: 2 }) }), config)).toEqual({
      depth: 2,
      reason: ResearchDepthLimitReason.PLAN_CAP,
    });
  });

  it('keeps level 5 off until an admin switches it on, for admins too', () => {
    const five = facts({ limit: limit({ maxDepth: 5 }) });
    expect(decideDepthCap(5, five, config)).toEqual({
      depth: 4,
      reason: ResearchDepthLimitReason.LEVEL_FIVE_OFF,
    });
    expect(decideDepthCap(5, facts({ isAdmin: true }), config).depth).toBe(4);
    expect(decideDepthCap(5, five, { ...config, level5Enabled: true })).toEqual({
      depth: 5,
      reason: null,
    });
  });

  it('gives a plan with no row the fallback cap, never a deep level', () => {
    expect(decideDepthCap(4, facts({ limit: null }), { ...config, fallbackMaxDepth: 5 })).toEqual({
      depth: 3,
      reason: ResearchDepthLimitReason.PLAN_CAP,
    });
    expect(
      decideDepthCap(3, facts({ limit: null }), { ...config, fallbackMaxDepth: 2 }).depth,
    ).toBe(2);
  });

  it('fails closed for deep levels when the plan cannot be read', () => {
    const unreadable = facts({ readable: false, planSlug: null, limit: null });
    expect(decideDepthCap(5, unreadable, { ...config, level5Enabled: true })).toEqual({
      depth: 3,
      reason: ResearchDepthLimitReason.PLAN_UNREADABLE,
    });
    expect(decideDepthCap(2, unreadable, config)).toEqual({ depth: 2, reason: null });
  });
});

describe('decideWithUsage (monthly bounds)', () => {
  it('allows a deep run inside both bounds', () => {
    expect(decideWithUsage(4, limit(), idle, 100)).toEqual({ depth: 4, reason: null });
  });

  it('drops to 3 when the monthly deep runs are used up', () => {
    expect(decideWithUsage(4, limit(), { ...idle, deepRuns: 2 }, 100)).toEqual({
      depth: 3,
      reason: ResearchDepthLimitReason.DEEP_RUNS_USED,
    });
  });

  it('allows no deep run for a plan with zero deep runs or no row', () => {
    expect(decideWithUsage(4, limit({ monthlyDeepRuns: 0 }), idle, 0).depth).toBe(3);
    expect(decideWithUsage(5, null, idle, 0).depth).toBe(3);
  });

  it('refuses a deep run whose upper estimate does not fit the money left, held runs included', () => {
    const budgeted = limit({ monthlyBudgetMicroUsd: 1000 });
    const usage = { deepRuns: 0, spentMicroUsd: 500, heldMicroUsd: 300 };
    expect(decideWithUsage(4, budgeted, usage, 201)).toEqual({
      depth: 3,
      reason: ResearchDepthLimitReason.BUDGET_USED,
    });
    expect(decideWithUsage(4, budgeted, usage, 200).depth).toBe(4);
  });

  it('drops every run to a quick lookup once the money budget is spent', () => {
    const budgeted = limit({ monthlyBudgetMicroUsd: 1000 });
    expect(decideWithUsage(3, budgeted, { ...idle, spentMicroUsd: 1000 }, 0)).toEqual({
      depth: 1,
      reason: ResearchDepthLimitReason.BUDGET_USED,
    });
    expect(decideWithUsage(1, budgeted, { ...idle, spentMicroUsd: 9999 }, 0)).toEqual({
      depth: 1,
      reason: null,
    });
  });
});
