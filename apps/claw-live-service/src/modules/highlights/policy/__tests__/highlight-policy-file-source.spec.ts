// ADR-254: `fileSourceEnabled` and `maxUploadBytes` are optional, like the other settings added
// after version 1. A version without them parses unchanged; nothing writes them on its own.

import { describe, expect, it } from 'vitest';

import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import {
  HIGHLIGHT_DISK_BYTES_CEILING,
  HIGHLIGHT_SOURCE_BYTES_CEILING,
} from '../constants/highlight-policy-schema.constants';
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

describe('the per-user open upload cap', () => {
  it('is optional, absent from the seed, and sends its range to the admin editor', () => {
    expect(seed()).not.toHaveProperty('maxOpenUploadBytesPerUser');
    const settings = { ...seed(), maxOpenUploadBytesPerUser: 8 * 1024 ** 3 };
    expect(highlightPolicySchema.parse(settings)).toEqual(settings);
    expect(HIGHLIGHT_POLICY_BOUNDS.added.maxOpenUploadBytesPerUser).toEqual({
      min: 1,
      max: HIGHLIGHT_DISK_BYTES_CEILING,
    });
  });

  it('refuses a value outside the range or not a whole number', () => {
    for (const value of [0, HIGHLIGHT_DISK_BYTES_CEILING + 1, 1.5, '5', null]) {
      const change = { ...seed(), maxOpenUploadBytesPerUser: value };
      expect([value, highlightPolicySchema.safeParse(change).success]).toEqual([value, false]);
    }
  });
});

describe('the open upload cap may not be below the largest upload', () => {
  const MIB = 1024 ** 2;
  /** The largest file ClamAV can scan, which bounds every upload. */
  const SCAN_MAX = 2_147_483_645;
  const parse = (change: object) => highlightPolicySchema.safeParse({ ...seed(), ...change });

  it('refuses a smaller cap and names the field', () => {
    const refused = parse({ maxUploadBytes: 64 * MIB, maxOpenUploadBytesPerUser: 64 * MIB - 1 });
    expect(refused.success).toBe(false);
    expect(refused.error?.issues.map((found) => [found.path, found.message])).toEqual([
      [['maxOpenUploadBytesPerUser'], 'is below the largest upload'],
    ]);
    expect(parse({ maxOpenUploadBytesPerUser: 1 }).success).toBe(false);
  });

  it('accepts a cap equal to the largest file that can really be uploaded', () => {
    expect(parse({ maxUploadBytes: 64 * MIB, maxOpenUploadBytesPerUser: 64 * MIB }).success).toBe(
      true,
    );
    expect(parse({ maxUploadBytes: 4096 * MIB, maxOpenUploadBytesPerUser: SCAN_MAX }).success).toBe(
      true,
    );
    expect(parse({ maxOpenUploadBytesPerUser: SCAN_MAX - 1 }).success).toBe(false);
  });
});

describe('the Free upload settings', () => {
  it('takes them as optional numbers in range and writes neither by itself', () => {
    expect(seed()).not.toHaveProperty('freeMaxOpenUploadBytesPerUser');
    expect(seed()).not.toHaveProperty('freeUploadSharePercent');
    const settings = {
      ...seed(),
      freeMaxOpenUploadBytesPerUser: 4 * 1024 ** 3,
      freeUploadSharePercent: 30,
    };
    expect(highlightPolicySchema.parse(settings)).toEqual(settings);
    for (const change of [
      { freeUploadSharePercent: 0 },
      { freeUploadSharePercent: 101 },
      { freeUploadSharePercent: 12.5 },
      { freeMaxOpenUploadBytesPerUser: 0 },
    ]) {
      expect(highlightPolicySchema.safeParse({ ...seed(), ...change }).success).toBe(false);
    }
  });

  it('refuses a Free cap below the largest upload: a single upload is never reduced', () => {
    const refused = highlightPolicySchema.safeParse({
      ...seed(),
      maxUploadBytes: 64 * 1024 ** 2,
      freeMaxOpenUploadBytesPerUser: 64 * 1024 ** 2 - 1,
    });
    expect(refused.error?.issues.map((found) => [found.path, found.message])).toEqual([
      [['freeMaxOpenUploadBytesPerUser'], 'is below the largest upload'],
    ]);
  });
});
