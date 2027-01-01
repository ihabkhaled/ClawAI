import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { DeploymentCredentialRepository } from '../deployment-credential.repository';

describe.skipIf(!specDatabaseUrl)('DeploymentCredentialRepository on PostgreSQL', () => {
  let repository: DeploymentCredentialRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new DeploymentCredentialRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('keeps a single row through writes and reports a delete of nothing', async () => {
    const data = {
      repository: 'o/r',
      ref: 'main',
      encryptedToken: 'sealed',
      tokenLastFour: '0000',
      encryptionKeyVersion: 1,
      updatedByUserId: null,
    };

    const first = await repository.upsert(data);
    const second = await repository.upsert({ ...data, ref: 'next' });

    expect(second.id).toBe(first.id);
    expect((await repository.find())?.ref).toBe('next');
    expect(await repository.delete()).toBe(true);
    expect(await repository.delete()).toBe(false);
    expect(await repository.find()).toBeNull();
  });
});
