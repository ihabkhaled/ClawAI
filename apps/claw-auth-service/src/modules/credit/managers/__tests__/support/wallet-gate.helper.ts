import { type Mock, vi } from 'vitest';

type GatedInput = { gate?: (tx: never) => Promise<number> };

/**
 * A wallet-service mock that behaves like the real one around the hold's state change: the gate runs first,
 * and a gate that changed no row (the hold was no longer RESERVED) moves nothing and answers `null`.
 */
export function gatedWalletMock(answer: unknown): Mock {
  return vi.fn().mockImplementation(async (input: GatedInput) => {
    if (input.gate !== undefined && (await input.gate(undefined as never)) === 0) {
      return null;
    }
    return typeof answer === 'function'
      ? (answer as (given: GatedInput) => unknown)(input)
      : answer;
  }) as unknown as Mock;
}

/** How many calls to a gated wallet mock actually moved money (answered something other than `null`). */
export async function movedCount(mock: Mock): Promise<number> {
  const answers = await Promise.allSettled(
    mock.mock.results.map((result) => result.value as unknown),
  );
  return answers.filter((answer) => answer.status === 'fulfilled' && answer.value !== null).length;
}
