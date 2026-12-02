// ADR-254: `fileSourceEnabled` and `maxUploadBytes` are optional, like the other settings added
// after version 1. A version without them parses unchanged; nothing writes them on its own.

import { describe, expect, it } from 'vitest';

import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import { HIGHLIGHT_SOURCE_BYTES_CEILING } from '../constants/highlight-policy-schema.constants';
import { HIGHLIGHT_POLICY_BOUNDS } from '../constants/highlight-policy-bounds.constants';
import { highlightPolicySchema } from '../schemas/highlight-policy.schema';

const seed = () => seededPolicy({ featureEnabled: false });

describe('the file-source policy keys', () => {
  it('are absent from the seed and from a parsed policy', () => {
    expect(seed()).not.toHaveProperty('fileSourceEnabled');
    expect(seed()).not.toHaveProperty('maxUploadBytes');
    expect(highlightPolicySchema.parse(seed())).toEqual(seed());
  });

  it('accept a switch and a size inside the range', () => {
    const settings = { ...seed(), fileSourceEnabled: false, maxUploadBytes: 2 * 1024 ** 3 };
    expect(highlightPolicySchema.parse(settings)).toEqual(settings);
    expect(highlightPolicySchema.safeParse({ ...seed(), fileSourceEnabled: true }).success).toBe(
      true,
    );
  });

  it('refuse a size outside the range, a non-number and a non-boolean switch', () => {
    for (const change of [
      { maxUploadBytes: 0 },
      { maxUploadBytes: HIGHLIGHT_SOURCE_BYTES_CEILING + 1 },
      { maxUploadBytes: 1.5 },
      { maxUploadBytes: '5' },
      { fileSourceEnabled: 'no' },
      { fileSourceEnabled: 0 },
    ]) {
      expect([change, highlightPolicySchema.safeParse({ ...seed(), ...change }).success]).toEqual([
        change,
        false,
      ]);
    }
  });

  it('send their range to the admin editor', () => {
    expect(HIGHLIGHT_POLICY_BOUNDS.added.maxUploadBytes).toEqual({
      min: 1,
      max: HIGHLIGHT_SOURCE_BYTES_CEILING,
    });
  });
});
