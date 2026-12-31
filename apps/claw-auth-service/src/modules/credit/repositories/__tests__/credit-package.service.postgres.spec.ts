import { randomUUID } from 'node:crypto';

import { BillingErrorCode } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedUser } from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { CreditPackageService } from '../../services/credit-package.service';
import { CreditPackageRepository } from '../credit-package.repository';

describe.skipIf(!specDatabaseUrl)('CreditPackageService on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let service: CreditPackageService;
  let actorUserId: string;

  beforeAll(async () => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    service = new CreditPackageService(new CreditPackageRepository(prisma));
    actorUserId = (await seedUser(prisma, {})).id;
  });

  afterAll(async () => {
    await close();
  });

  const create = () => service.createPackage({ slug: `svc-${randomUUID()}`, displayOrder: 3 });
  const publish = (packageId: string, priceMinor: number) =>
    service.publishVersion({
      packageId,
      priceMinor,
      currency: 'USD',
      creditMicroUsd: 7_000_000n,
      actorUserId,
    });

  it('does not sell a package that has no price yet, nor list it', async () => {
    const created = await create();

    expect(created).toMatchObject({ priceMinor: 0, creditMicroUsd: 0, versionId: '' });
    await expect(service.requirePurchasable(created.id)).rejects.toMatchObject({
      code: BillingErrorCode.CREDIT_PACKAGE_INACTIVE,
    });
    const listed = [...(await service.listPurchasable()), ...(await service.listForOperator())];
    expect(listed.map((view) => view.id)).not.toContain(created.id);
  });

  it('sells the newest published price and keeps one row per package in both lists', async () => {
    const created = await create();
    await publish(created.id, 500);
    const second = await publish(created.id, 900);

    await expect(service.requirePurchasable(created.id)).resolves.toEqual(second);
    for (const list of [await service.listPurchasable(), await service.listForOperator()]) {
      expect(list.filter((view) => view.id === created.id)).toEqual([second]);
    }
  });

  it('refuses a duplicate slug and an unknown package', async () => {
    const created = await create();

    await expect(
      service.createPackage({ slug: created.slug, displayOrder: 1 }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(service.requirePurchasable(randomUUID())).rejects.toMatchObject({
      code: BillingErrorCode.CREDIT_PACKAGE_NOT_FOUND,
    });
    await expect(publish(randomUUID(), 1)).rejects.toMatchObject({ status: 404 });
  });
});
