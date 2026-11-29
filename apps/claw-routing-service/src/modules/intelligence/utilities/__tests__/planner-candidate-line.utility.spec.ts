import { describe, expect, it } from 'vitest';
import type { PlannerCandidate } from '../../types/ai-route-plan.types';
import { formatPlannerCandidateLine } from '../planner-candidate-line.utility';

/** The manager method this utility replaced, kept here only to prove the lines match. */
function oldFormatCandidate(c: PlannerCandidate): string {
  const fields: string[] = [`${c.provider}/${c.model}`];
  if (c.qualityTier) fields.push(`tier=${c.qualityTier}`);
  if (c.costClass) fields.push(`cost=${c.costClass}`);
  if (c.latencyClass) fields.push(`latency=${c.latencyClass}`);
  if (c.privacyClass) fields.push(`privacy=${c.privacyClass}`);
  if (c.supportsTools !== null && c.supportsTools !== undefined) {
    fields.push(`tools=${String(c.supportsTools)}`);
  }
  if (c.supportsVision !== null && c.supportsVision !== undefined) {
    fields.push(`vision=${String(c.supportsVision)}`);
  }
  if (c.supportsLongContext !== null && c.supportsLongContext !== undefined) {
    fields.push(`longCtx=${String(c.supportsLongContext)}`);
  }
  if (c.domainStrengths && c.domainStrengths.length > 0) {
    fields.push(`strong=[${c.domainStrengths.slice(0, 4).join(',')}]`);
  }
  if (c.weakDomains && c.weakDomains.length > 0) {
    fields.push(`weak=[${c.weakDomains.slice(0, 4).join(',')}]`);
  }
  if (c.requiresCredit !== undefined) {
    fields.push(`credit=${c.requiresCredit ? 'yes' : 'no'}`);
  }
  if (c.inputCostPer1M !== null && c.inputCostPer1M !== undefined) {
    fields.push(`in$/1M=${c.inputCostPer1M}`);
  }
  if (c.outputCostPer1M !== null && c.outputCostPer1M !== undefined) {
    fields.push(`out$/1M=${c.outputCostPer1M}`);
  }
  if (c.contextWindowTokens !== null && c.contextWindowTokens !== undefined) {
    fields.push(`ctx=${c.contextWindowTokens}`);
  }
  if (c.inFlightCount !== undefined) {
    fields.push(`inflight=${c.inFlightCount}`);
  }
  return `- ${fields.join(' | ')}`;
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function maybe<T>(random: () => number, values: readonly T[]): T | undefined {
  const index = Math.floor(random() * (values.length + 1));
  return index === values.length ? undefined : values[index];
}

function randomCandidate(random: () => number): PlannerCandidate {
  return {
    provider: 'GEMINI',
    model: 'gemini-2.5-flash',
    isAvailable: true,
    isRouterOnly: false,
    isExecutionModel: true,
    qualityTier: maybe(random, ['A', '', null]),
    costClass: maybe(random, ['STANDARD', '', null]),
    latencyClass: maybe(random, ['FAST', null]),
    privacyClass: maybe(random, ['CLOUD', '']),
    supportsTools: maybe(random, [true, false, null]),
    supportsVision: maybe(random, [true, false, null]),
    supportsLongContext: maybe(random, [true, false, null]),
    domainStrengths: maybe(random, [[], ['code'], ['a', 'b', 'c', 'd', 'e']]),
    weakDomains: maybe(random, [[], ['math', 'law']]),
    requiresCredit: maybe(random, [true, false]),
    inputCostPer1M: maybe(random, [0, 0.3, 15, null]),
    outputCostPer1M: maybe(random, [2.5, null]),
    contextWindowTokens: maybe(random, [1_048_576, null]),
    inFlightCount: maybe(random, [0, 3]),
  };
}

describe('formatPlannerCandidateLine', () => {
  it('writes the same prompt line the manager wrote, for 5,000 generated candidates', () => {
    const random = seededRandom(11);
    for (let run = 0; run < 5000; run += 1) {
      const candidate = randomCandidate(random);
      expect(formatPlannerCandidateLine(candidate)).toBe(oldFormatCandidate(candidate));
    }
  });

  it('lists every known field and leaves unknown ones out', () => {
    expect(
      formatPlannerCandidateLine({
        provider: 'OPENAI',
        model: 'gpt-4o-mini',
        isAvailable: true,
        isRouterOnly: false,
        isExecutionModel: true,
        qualityTier: 'B',
        supportsTools: false,
        domainStrengths: ['code'],
        requiresCredit: true,
        inputCostPer1M: 0.15,
      }),
    ).toBe(
      '- OPENAI/gpt-4o-mini | tier=B | tools=false | strong=[code] | credit=yes | in$/1M=0.15',
    );
  });
});
