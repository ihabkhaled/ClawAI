import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { GpuBackend } from '../../../../common/enums';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type HardwareSnapshot } from '../../types/hardware.types';
import { HardwareSnapshotRepository } from '../hardware-snapshot.repository';

// The only spec that writes snapshots, so the table-wide latest and prune are its own.
describe.skipIf(!specDatabaseUrl)('HardwareSnapshotRepository on PostgreSQL', () => {
  let repository: HardwareSnapshotRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new HardwareSnapshotRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const snapshot = (year: number): HardwareSnapshot => ({
    totalRamGb: 64,
    freeRamGb: 32,
    totalDiskGb: 500,
    freeDiskGb: year - 1900,
    cpuCores: 16,
    platform: 'linux',
    gpus: [{ name: 'gpu', vramGb: 24 }] as unknown as HardwareSnapshot['gpus'],
    gpuBackend: GpuBackend.CUDA,
    capturedAt: new Date(Date.UTC(year, 0, 1)),
  });

  it('returns the newest snapshot with its GPUs, and prunes all but the newest ones', async () => {
    await repository.insert(snapshot(2021));
    await repository.insert(snapshot(2023));
    await repository.insert(snapshot(2022));

    expect(await repository.findLatest()).toEqual(snapshot(2023));

    await repository.pruneOlderThan(10);
    await repository.pruneOlderThan(1);
    expect(await repository.findLatest()).toEqual(snapshot(2023));
    await repository.pruneOlderThan(0);
    expect(await repository.findLatest()).toBeNull();
  });
});
