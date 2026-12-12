import type { CachedSettingsReader } from '@claw/shared-settings';

import { GENERATION_OWNER_CAP_CEILING } from '../../constants/generation.constants';
import {
  createLoadedSettingsReader,
  createSettingsReader,
  DEFAULT_OWNER_MAX_RUNNING,
  storedRow,
} from '../../repositories/__tests__/support/repository-deps.helper';
import { effectiveOwnerMaxRunning } from '../owner-max-running.utility';

const KEY = 'thread-generation.ownerMaxRunning';

describe('effectiveOwnerMaxRunning', () => {
  it('serves the old constant (2) while the table is empty or unloaded', () => {
    expect(effectiveOwnerMaxRunning(createSettingsReader())).toBe(2);
    expect(DEFAULT_OWNER_MAX_RUNNING).toBe(2);
  });

  it.each([
    ['1', 1],
    ['2', 2],
    ['3', 3],
  ])('serves a stored %s as %i', async (stored, expected) => {
    const reader = await createLoadedSettingsReader(async () => [storedRow(KEY, stored)]);

    expect(effectiveOwnerMaxRunning(reader)).toBe(expected);
  });

  it('clamps whatever the reader returns to half a replica', () => {
    const reader = { get: () => 99 } as unknown as CachedSettingsReader;

    expect(effectiveOwnerMaxRunning(reader)).toBe(GENERATION_OWNER_CAP_CEILING);
  });

  it('serves the default for a stored value outside the bounds (never clamps a bad row up)', async () => {
    const reader = await createLoadedSettingsReader(async () => [storedRow(KEY, '9')]);

    expect(effectiveOwnerMaxRunning(reader)).toBe(2);
  });

  it('serves the default for a stored value that is not a number', async () => {
    const reader = await createLoadedSettingsReader(async () => [storedRow(KEY, 'many')]);

    expect(effectiveOwnerMaxRunning(reader)).toBe(2);
  });
});
