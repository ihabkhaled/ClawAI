import { HighlightStage } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_PLATFORM_CHARGE_KEY_MAX_CHARS } from '../constants/highlight-platform-charge.constants';
import { HighlightPlatformChargeCategory as Step } from '../enums/highlight-platform-charge-category.enum';
import {
  highlightPlatformChargeCategoryOf,
  highlightPlatformChargeKey,
  highlightPlatformChargeKeyPrefix,
} from '../utilities/highlight-platform-charge.utility';
import { highlightSweepShare } from '../utilities/highlight-platform-calls.utility';

const UUID = '3f2b8c1e-5a47-4d0e-9b6f-1c2d3e4f5a6b';

describe('which platform call is a charged step', () => {
  it.each([
    [HighlightStage.COPY, `hlp:${UUID}:research:12`, Step.CLIP_RESEARCH],
    [HighlightStage.RENDER, `hlk:${UUID}:1:240`, Step.CAPTION_CORRECTION],
    [HighlightStage.OBSERVE, `hlp:${UUID}:u0#3`, Step.SWEEP],
  ])('%s %s is %s', (stage, requestId, step) => {
    expect(highlightPlatformChargeCategoryOf({ stage, requestId })).toBe(step);
  });

  it.each([
    [HighlightStage.COPY, `hlp:${UUID}:clip:3`],
    [HighlightStage.COPY, `hlp:${UUID}:research:x`],
    [HighlightStage.COPY, `hlp:${UUID}:research:12345`],
    [HighlightStage.RENDER, `hlc:${UUID}:1:240`],
    [HighlightStage.RENDER, `hlk:${UUID}:1`],
    [HighlightStage.RENDER, `hlk:${UUID}:123:1`],
    [HighlightStage.RESEARCH, `hlp:${UUID}:identify`],
    [HighlightStage.SCAN, `hlp:${UUID}:u0`],
    [HighlightStage.JUDGE, `hlp:${UUID}:u0`],
  ])('%s %s stays the platform’s cost', (stage, requestId) => {
    expect(highlightPlatformChargeCategoryOf({ stage, requestId })).toBeNull();
  });
});

describe('the platform charge key', () => {
  it('is one fixed key per category and request id, under the category prefix', () => {
    const key = highlightPlatformChargeKey(Step.CLIP_RESEARCH, `hlp:${UUID}:research:2`);
    expect(key).toBe(`hlx:rs:hlp:${UUID}:research:2`);
    expect(key.startsWith(highlightPlatformChargeKeyPrefix(Step.CLIP_RESEARCH))).toBe(true);
    expect(highlightPlatformChargeKey(Step.CLIP_RESEARCH, `hlp:${UUID}:research:2`)).toBe(key);
  });

  it('keeps the four categories apart and never collides with a pick or a plan fee key', () => {
    const prefixes = Object.values(Step).map((step) => highlightPlatformChargeKeyPrefix(step));
    expect(new Set(prefixes).size).toBe(4);
    for (const prefix of prefixes) {
      expect(prefix.startsWith('hlx:')).toBe(true);
      expect(prefix.startsWith('hlm:')).toBe(false);
    }
  });

  it('fits the ledger column for the longest id any step builds, and refuses a longer one', () => {
    const clipPiece = `hl:${UUID}:clip:${UUID}:36`;
    for (const step of Object.values(Step)) {
      expect(highlightPlatformChargeKey(step, clipPiece).length).toBeLessThanOrEqual(
        HIGHLIGHT_PLATFORM_CHARGE_KEY_MAX_CHARS,
      );
    }
    expect(() => highlightPlatformChargeKey(Step.SWEEP, 'x'.repeat(130))).toThrow(RangeError);
  });
});

describe('the sweep share of a doubled OBSERVE', () => {
  it('is the half the second pass added, for a 98.6-minute source', () => {
    expect(highlightSweepShare(5_914_000)).toEqual({ numerator: 370n, denominator: 740n });
  });

  it('is nothing for a source with no second pass', () => {
    for (const ms of [0, 1_000, 7_999]) {
      expect(highlightSweepShare(ms).numerator).toBe(0n);
    }
  });

  it('is never more than the whole call', () => {
    for (const ms of [8_000, 60_000, 600_000, 5_914_000, 14_400_000]) {
      const { numerator, denominator } = highlightSweepShare(ms);
      expect(denominator).toBeGreaterThan(0n);
      expect(numerator).toBeLessThanOrEqual(denominator);
    }
  });
});
