// ADR-237 note (2026-12-02): `youtubeDownloadScopeEnabled` is an optional switch added after
// version 1, off when absent. An older live-service refuses a version that carries it, so nothing
// may write it on its own: not the seed and not a migration.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import { highlightPolicySchema } from '../schemas/highlight-policy.schema';

const seed = () => seededPolicy({ featureEnabled: false });
const KEY = 'youtubeDownloadScopeEnabled';
const MIGRATIONS = join(__dirname, '..', '..', '..', '..', '..', 'prisma', 'migrations');

describe('the youtube.download policy switch', () => {
  it('is absent from the seed and from a parsed policy, which means off', () => {
    expect(seed()).not.toHaveProperty(KEY);
    expect(highlightPolicySchema.parse(seed())).not.toHaveProperty(KEY);
  });

  it('accepts true and false and keeps the value', () => {
    for (const value of [true, false]) {
      const settings = { ...seed(), [KEY]: value };
      expect(highlightPolicySchema.parse(settings)).toEqual(settings);
    }
  });

  it('refuses anything that is not a boolean', () => {
    for (const value of ['yes', 'true', 1, 0, null, {}]) {
      expect([value, highlightPolicySchema.safeParse({ ...seed(), [KEY]: value }).success]).toEqual(
        [value, false],
      );
    }
  });

  it('stays strict: a misspelled key is still refused', () => {
    expect(highlightPolicySchema.safeParse({ ...seed(), youtubeDownloadScope: true }).success).toBe(
      false,
    );
  });

  // An older image refuses a stored version with an unknown key, so a migration must never insert one.
  it('is written by no migration', () => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own migrations folder
    const folders = readdirSync(join(MIGRATIONS, 'app'), { withFileTypes: true });
    const files = folders
      .filter((entry) => entry.isDirectory() && entry.name !== 'refs')
      .flatMap((entry) =>
        ['migration.ts', 'ops.json'].map((name) => join(MIGRATIONS, 'app', entry.name, name)),
      );
    expect(files.length).toBeGreaterThan(0);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- this service's own migration files
    const offenders = files.filter((file) => readFileSync(file, 'utf8').includes(KEY));
    expect(offenders).toEqual([]);
  });
});
