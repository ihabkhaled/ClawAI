import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { BinaryReleaseRepository } from '../binary-release.repository';

describe.skipIf(!specDatabaseUrl)('BinaryReleaseRepository on PostgreSQL', () => {
  let repository: BinaryReleaseRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new BinaryReleaseRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('keeps exactly the last installed release of a platform active', async () => {
    const platform = randomUUID();
    const other = randomUUID();
    const release = (version: string, binaryPath = version): Promise<void> =>
      repository.upsertActive({
        version,
        platform,
        archiveUrl: 'http://release.test',
        archiveSha256: 'sha',
        binaryPath,
      });
    await repository.upsertActive({
      version: '1',
      platform: other,
      archiveUrl: 'http://release.test',
      archiveSha256: 'sha',
      binaryPath: '/other',
    });
    expect(await repository.findActive(platform)).toBeNull();

    await release('1');
    await release('2');
    expect(await repository.findActive(platform)).toMatchObject({ version: '2', platform });
    const second = await repository.findActive(platform);

    await release('1', '/again');
    expect(await repository.findActive(platform)).toMatchObject({
      version: '1',
      binaryPath: '/again',
    });
    await release('2');
    expect((await repository.findActive(platform))?.id).toBe(second?.id);
    expect((await repository.findActive(other))?.binaryPath).toBe('/other');
  });
});
