import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightTokenReserveKind } from '../../../contracts/enums/highlight-token-reserve-kind.enum';
import { HighlightError } from '../../../contracts/errors/highlight.error';
import type { HighlightTokenMeterPort } from '../../../contracts/ports/highlight-token-meter.port';
import type {
  HighlightTokenHold,
  HighlightTokenReservation,
  HighlightTokenReserveInput,
  HighlightTokenUsage,
} from '../../../contracts/types/highlight-token.types';

export type FakeTokenMeter = HighlightTokenMeterPort & {
  /** Tokens counted on the day: holds and settled usage, as auth's one counter would. */
  readonly counted: () => number;
  readonly reserved: HighlightTokenReserveInput[];
  readonly settled: HighlightTokenUsage[];
  readonly released: HighlightTokenHold[];
  /** What the next reserve answers instead of holding. */
  answer: HighlightTokenReserveKind.EMPTY | HighlightTokenReserveKind.UNAVAILABLE | 'HELD' | 'BUSY';
};

/**
 * An in-memory stand-in for the token meter: the model specs prove what a call does with its hold
 * (taken before, settled once on a usable reply, given back otherwise), never auth's counting.
 */
export function fakeTokenMeter(room: number | null = null): FakeTokenMeter {
  let used = 0;
  let next = 0;
  const meter: FakeTokenMeter = {
    answer: 'HELD',
    reserved: [],
    settled: [],
    released: [],
    counted: () => used,
    reserve(input: HighlightTokenReserveInput): Promise<HighlightTokenReservation> {
      meter.reserved.push(input);
      if (meter.answer === 'BUSY') {
        return Promise.reject(new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE));
      }
      if (meter.answer === HighlightTokenReserveKind.UNAVAILABLE) {
        return Promise.resolve({ kind: HighlightTokenReserveKind.UNAVAILABLE });
      }
      if (
        meter.answer === HighlightTokenReserveKind.EMPTY ||
        (room !== null && used + input.estimatedTokens > room)
      ) {
        return Promise.resolve({ kind: HighlightTokenReserveKind.EMPTY });
      }
      used += input.estimatedTokens;
      next += 1;
      return Promise.resolve({
        kind: HighlightTokenReserveKind.HELD,
        hold: {
          id: `hold${String(next)}`,
          userId: input.userId,
          heldTokens: input.estimatedTokens,
        },
      });
    },
    settle(hold: HighlightTokenHold, usage: HighlightTokenUsage): Promise<void> {
      meter.settled.push(usage);
      used += usage.inputTokens + usage.outputTokens - hold.heldTokens;
      return Promise.resolve();
    },
    release(hold: HighlightTokenHold): Promise<void> {
      meter.released.push(hold);
      used -= hold.heldTokens;
      return Promise.resolve();
    },
    releaseForJob: () => Promise.resolve(0),
  };
  return meter;
}
