import type { BillingGateway } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { GatewayMode } from '../../enums/gateway-mode.enum';
import type { GatewayConfigurationWrite } from '../../types/gateway-config.types';
import { GatewayConfigRepository } from '../gateway-config.repository';

describe.skipIf(!specDatabaseUrl)('GatewayConfigRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: GatewayConfigRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new GatewayConfigRepository(prisma);
  });

  afterAll(async () => close());

  // A made-up gateway name, so this spec never touches another spec's configuration.
  const gatewayName = (): BillingGateway => uid('GW') as BillingGateway;
  const write = (
    overrides: Partial<GatewayConfigurationWrite> = {},
  ): GatewayConfigurationWrite => ({
    isEnabled: false,
    mode: GatewayMode.SANDBOX,
    encryptedCredentials: { key: 'cipher' },
    options: { currency: 'USD' },
    encryptionKeyVersion: 1,
    ...overrides,
  });

  it('writes a gateway once and updates it in place', async () => {
    const gateway = gatewayName();

    const created = await repository.upsert(gateway, write());
    const updated = await repository.upsert(
      gateway,
      write({ isEnabled: true, mode: GatewayMode.LIVE }),
    );

    expect(updated.id).toBe(created.id);
    expect(await repository.findByGateway(gateway)).toMatchObject({
      isEnabled: true,
      mode: GatewayMode.LIVE,
      encryptedCredentials: { key: 'cipher' },
      options: { currency: 'USD' },
    });
    expect(await repository.findByGateway(gatewayName())).toBeNull();
    const off = gatewayName();
    await repository.upsert(off, write());
    const all = (await repository.findAll()).map((row) => row.gateway);
    expect(all).toEqual(expect.arrayContaining([gateway, off]));
    const enabled = (await repository.findEnabled()).map((row) => row.gateway);
    expect(enabled).toContain(gateway);
    expect(enabled).not.toContain(off);
  });

  it('imports the environment once and refuses a changed file under the same version', async () => {
    const gateway = gatewayName();
    const input = {
      name: uid('seed'),
      version: 1,
      checksum: 'a',
      configurations: [{ gateway, ...write() }],
    };

    const results = await Promise.all([
      repository.importEnvironmentOnce(input),
      repository.importEnvironmentOnce(input),
    ]);
    expect([...results].sort()).toEqual(['ALREADY_APPLIED', 'APPLIED']);
    expect(await repository.importEnvironmentOnce({ ...input, checksum: 'b' })).toBe(
      'CHECKSUM_MISMATCH',
    );
    const execution = await prisma.orm.public.SeedExecution.where({ name: input.name }).first();
    expect(execution).toMatchObject({ status: 'COMPLETED', checksum: 'a', error: null });

    // A later seed never overwrites what an admin has since changed.
    await repository.upsert(gateway, write({ mode: GatewayMode.LIVE }));
    expect(await repository.importEnvironmentOnce({ ...input, version: 2 })).toBe('APPLIED');
    expect((await repository.findByGateway(gateway))?.mode).toBe(GatewayMode.LIVE);
  });
});
