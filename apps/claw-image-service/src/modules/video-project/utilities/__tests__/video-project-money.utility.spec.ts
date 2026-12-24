import { VideoShotKind } from '../../../../generated/prisma';
import { StepAffordability } from '../../enums/video-project.enums';
import {
  assertMicroUsd,
  decideAffordability,
  holdExpiry,
  keepUntil,
  needsConfirmation,
  quoteWithinCap,
  stepFitsHold,
  sumMicroUsd,
} from '../video-project-money.utility';
import { NOW } from './video-project.fixtures';

describe('money in micro-dollars', () => {
  it('sums whole numbers and refuses fractions, negatives and unsafe totals', () => {
    expect(sumMicroUsd([100, 250, 0])).toBe(350);
    expect(() => assertMicroUsd(1.5)).toThrow(RangeError);
    expect(() => assertMicroUsd(-1)).toThrow(RangeError);
    expect(() => sumMicroUsd([Number.MAX_SAFE_INTEGER, 1])).toThrow(RangeError);
  });

  it('checks the cap and the confirm line', () => {
    expect(quoteWithinCap(600, 600)).toBe(true);
    expect(quoteWithinCap(601, 600)).toBe(false);
    expect(needsConfirmation(1_000_001, 1_000_000)).toBe(true);
    expect(needsConfirmation(1_000_000, 1_000_000)).toBe(false);
  });

  it('goes on when credit covers the step', () => {
    expect(
      decideAffordability({
        creditMicroUsd: 500,
        stepQuoteMicroUsd: 500,
        kind: VideoShotKind.FILMED,
        canDrawInstead: true,
      }),
    ).toBe(StepAffordability.GO);
  });

  it('draws a filmed shot when credit runs out, and stops for anything else', () => {
    const base = { creditMicroUsd: 10, stepQuoteMicroUsd: 500 };
    expect(decideAffordability({ ...base, kind: VideoShotKind.FILMED, canDrawInstead: true })).toBe(
      StepAffordability.DRAW_INSTEAD,
    );
    expect(
      decideAffordability({ ...base, kind: VideoShotKind.FILMED, canDrawInstead: false }),
    ).toBe(StepAffordability.STOP_NO_CREDIT);
    expect(decideAffordability({ ...base, kind: VideoShotKind.VOICE, canDrawInstead: true })).toBe(
      StepAffordability.STOP_NO_CREDIT,
    );
  });

  it('refuses a step whose wait, download and store do not fit under the hold', () => {
    expect(
      stepFitsHold({
        waitSeconds: 600,
        downloadSeconds: 100,
        storeSeconds: 100,
        holdTtlSeconds: 900,
      }),
    ).toBe(true);
    expect(
      stepFitsHold({
        waitSeconds: 720,
        downloadSeconds: 180,
        storeSeconds: 120,
        holdTtlSeconds: 900,
      }),
    ).toBe(false);
  });

  it('computes hold and keep expiry and refuses nonsense lengths', () => {
    expect(holdExpiry(NOW, 900).getTime()).toBe(NOW.getTime() + 900_000);
    expect(keepUntil(NOW, 7).getTime()).toBe(NOW.getTime() + 7 * 86_400_000);
    expect(() => holdExpiry(NOW, 0)).toThrow(RangeError);
    expect(() => keepUntil(NOW, -1)).toThrow(RangeError);
  });
});
