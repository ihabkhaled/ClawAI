import {
  HighlightCategory,
  HighlightErrorCode,
  HighlightStage,
  HighlightStageStatus,
  PaygSurface,
  Permission,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_CATEGORY_PACKS } from '../constants/highlight-category.constants';
import {
  HIGHLIGHT_CLIP_COUNT_CEILING,
  HIGHLIGHT_PICKS_MAX,
  HIGHLIGHT_PICKS_MIN,
  HIGHLIGHT_SOURCE_SECONDS_CEILING,
} from '../constants/highlight-limits.constants';
import {
  HIGHLIGHT_HEARTBEAT_MS,
  HIGHLIGHT_LEASE_MS,
  HIGHLIGHT_UNIT_BACKOFF_SECONDS,
} from '../constants/highlight-engine.constants';
import {
  HIGHLIGHT_STAGE_ORDER,
  HIGHLIGHT_STAGE_RULES,
} from '../constants/highlight-stage.constants';
import * as tokens from '../constants/highlight-tokens.constants';
import { HighlightError } from '../errors/highlight.error';
import {
  highlightAnalysisChargeKey,
  highlightModelRequestId,
  highlightRenderChargeKey,
} from '../utilities/highlight-charge-key.utility';
import { toEnumMember } from '../utilities/highlight-enum.utility';

describe('Highlight Studio contracts', () => {
  it('runs the stages in the shared enum order, each once', () => {
    expect([...HIGHLIGHT_STAGE_ORDER]).toEqual(Object.values(HighlightStage));
    expect(Object.keys(HIGHLIGHT_STAGE_RULES).sort()).toEqual(Object.values(HighlightStage).sort());
  });

  it('weights the stages to exactly 100 percent', () => {
    const total = HIGHLIGHT_STAGE_ORDER.reduce(
      (sum, stage) => sum + HIGHLIGHT_STAGE_RULES[stage].weight,
      0,
    );
    expect(total).toBe(100);
  });

  it('keeps the contract weights of the heavy stages', () => {
    expect(HIGHLIGHT_STAGE_RULES[HighlightStage.OBSERVE].weight).toBe(22);
    expect(HIGHLIGHT_STAGE_RULES[HighlightStage.RENDER].weight).toBe(18);
    expect(HIGHLIGHT_STAGE_RULES[HighlightStage.TRANSCRIBE].weight).toBe(14);
  });

  it('allows at most a tenth of units to fail in the gap-tolerant stages and none in the required ones', () => {
    expect(HIGHLIGHT_STAGE_RULES[HighlightStage.SCAN].maxFailedUnitRatio).toBe(0.1);
    expect(HIGHLIGHT_STAGE_RULES[HighlightStage.ACQUIRE].maxFailedUnitRatio).toBe(0);
    expect(HIGHLIGHT_STAGE_RULES[HighlightStage.FINALIZE].maxFailedUnitRatio).toBe(0);
  });

  it('leaves the judge rule to the JUDGE handler: one failed pick must not fail the stage', () => {
    // model:P:batch:N units: a pick whose provider is down fails 20-33% of all units. The handler's
    // completionFailure enforces at least minJudgeModels picks with 90% of their own batches done.
    expect(HIGHLIGHT_STAGE_RULES[HighlightStage.JUDGE].maxFailedUnitRatio).toBe(1);
    expect(HIGHLIGHT_STAGE_RULES[HighlightStage.COPY].maxFailedUnitRatio).toBe(1);
    expect(HIGHLIGHT_STAGE_RULES[HighlightStage.RENDER].maxFailedUnitRatio).toBe(1);
  });

  it('lists every category in exactly one pack', () => {
    const listed = HIGHLIGHT_CATEGORY_PACKS.flatMap((pack) => pack.categories);
    expect([...listed].sort()).toEqual(Object.values(HighlightCategory).sort());
    expect(new Set(listed).size).toBe(listed.length);
  });

  it('keeps the lease well above the heartbeat and the backoff growing', () => {
    expect(HIGHLIGHT_LEASE_MS).toBe(60_000);
    expect(HIGHLIGHT_HEARTBEAT_MS).toBe(10_000);
    expect(HIGHLIGHT_LEASE_MS / HIGHLIGHT_HEARTBEAT_MS).toBeGreaterThanOrEqual(3);
    expect([...HIGHLIGHT_UNIT_BACKOFF_SECONDS]).toEqual([10, 60, 300]);
  });

  it('keeps the contract ceilings', () => {
    expect(HIGHLIGHT_SOURCE_SECONDS_CEILING).toBe(6 * 3600);
    expect(HIGHLIGHT_CLIP_COUNT_CEILING).toBe(50);
    expect([HIGHLIGHT_PICKS_MIN, HIGHLIGHT_PICKS_MAX]).toEqual([3, 5]);
  });

  it('gives every port its own injection token', () => {
    const symbols = Object.values(tokens);
    expect(symbols).toHaveLength(22);
    expect(new Set(symbols).size).toBe(symbols.length);
    for (const symbol of symbols) expect(typeof symbol).toBe('symbol');
  });

  it('builds charge ids without an attempt number, so a retry reuses the same id', () => {
    expect(highlightAnalysisChargeKey('job1', 1200, 1800)).toBe('hl:job1:analysis:1200-1800');
    expect(highlightRenderChargeKey('rend1', 3)).toBe('hl:rend1:3');
    expect(highlightModelRequestId('job1', 'model:0:batch:4', 1)).toBe(
      'hlm:job1:model:0:batch:4:1',
    );
    expect(highlightAnalysisChargeKey('job1', 0, 600)).toBe(
      highlightAnalysisChargeKey('job1', 0, 600),
    );
  });

  it('keys the parts of a split analysis block apart, so no part is charged twice or not at all', () => {
    const whole = highlightAnalysisChargeKey('job1', 0, 600);
    const first = highlightAnalysisChargeKey('job1', 0, 300);
    const second = highlightAnalysisChargeKey('job1', 300, 600);
    expect(new Set([whole, first, second]).size).toBe(3);
  });

  it('refuses an analysis range that is not whole, non-negative and non-empty seconds', () => {
    expect(() => highlightAnalysisChargeKey('job1', 10, 10)).toThrow(RangeError);
    expect(() => highlightAnalysisChargeKey('job1', -1, 10)).toThrow(RangeError);
    expect(() => highlightAnalysisChargeKey('job1', 0.5, 10)).toThrow(RangeError);
  });

  it('converts between enum families by value', () => {
    expect(toEnumMember(HighlightStageStatus, 'DEGRADED')).toBe(HighlightStageStatus.DEGRADED);
    expect(toEnumMember(HighlightStageStatus, 'NOPE')).toBeNull();
  });

  it('carries a stable code and never more in an error', () => {
    const error = new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    expect(error.code).toBe('HIGHLIGHT_NOT_FOUND');
    expect(error.message).toBe('HIGHLIGHT_NOT_FOUND');
  });

  it('uses the two Highlight surfaces and permissions from the shared package', () => {
    expect(PaygSurface.HIGHLIGHT_STUDIO).toBe('HIGHLIGHT_STUDIO');
    expect(PaygSurface.HIGHLIGHT_MODELS).toBe('HIGHLIGHT_MODELS');
    expect(Permission.HIGHLIGHTS_USE).toBe('HIGHLIGHTS_USE');
    expect(Permission.ADMIN_HIGHLIGHTS_MANAGE).toBe('ADMIN_HIGHLIGHTS_MANAGE');
  });
});
