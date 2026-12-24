import { describe, expect, it } from 'vitest';

import { type InstallToolsOutcome } from '../plugin-connections.type';

/** Adding a kind to the union without a branch here stops this file compiling. */
function describeOutcome(outcome: InstallToolsOutcome): string {
  switch (outcome.kind) {
    case 'STORED':
      return `stored ${outcome.stored}`;
    case 'NO_USABLE_TOOLS':
      return `none usable, ${outcome.skipped} skipped`;
    case 'NOT_SIGNED_IN':
      return 'not signed in';
    case 'UNAVAILABLE':
      return 'unavailable';
    default: {
      const unreachable: never = outcome;
      return unreachable;
    }
  }
}

describe('InstallToolsOutcome', () => {
  it('has a branch for a platform whose tools none can be offered', () => {
    expect(describeOutcome({ kind: 'NO_USABLE_TOOLS', skipped: 3 })).toBe('none usable, 3 skipped');
  });

  it('keeps the other three outcomes', () => {
    expect(describeOutcome({ kind: 'STORED', stored: 2, skipped: 0, revoked: 0 })).toBe('stored 2');
    expect(describeOutcome({ kind: 'NOT_SIGNED_IN' })).toBe('not signed in');
    expect(describeOutcome({ kind: 'UNAVAILABLE' })).toBe('unavailable');
  });
});
