import { BillingGateway, PaymentMethodStatus } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type PaymentMethod } from '../../../../generated/prisma';
import {
  customerRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/money-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { type CreatePaymentMethodData } from '../../types/subscription-repository.types';
import { PaymentMethodRepository } from '../payment-method.repository';

describe.skipIf(!specDatabaseUrl)('PaymentMethodRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: PaymentMethodRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PaymentMethodRepository(prisma);
  });

  afterAll(async () => close());

  const vault = async (
    userId: string,
    overrides: Partial<CreatePaymentMethodData> = {},
  ): Promise<PaymentMethod> =>
    repository.create({
      id: uid('pm'),
      userId,
      billingCustomerId: await customerRow(prisma, uid('customer')),
      gateway: BillingGateway.PAYPAL,
      encryptedToken: 'cipher',
      encryptionKeyVersion: 1,
      tokenBlindIndex: uid('blind'),
      type: 'CARD',
      brand: 'visa',
      last4: '4242',
      expiryMonth: 1,
      expiryYear: 2030,
      isDefault: false,
      consentedAt: new Date('2026-01-01T00:00:00.000Z'),
      ...overrides,
    });

  it('lists the default card first, then the newest, and only the owner active ones', async () => {
    const userId = uid('user');
    const older = await vault(userId, { isDefault: true });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const middle = await vault(userId);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const newest = await vault(userId);
    await vault(uid('user'));

    const ids = (await repository.listActiveForUser(userId)).map((row) => row.id);
    expect(ids).toEqual([older.id, newest.id, middle.id]);
  });

  it('finds a card by owner and by blind index, never for another user', async () => {
    const userId = uid('user');
    const card = await vault(userId);

    expect((await repository.findOwned(userId, card.id))?.consentedAt).toEqual(
      new Date('2026-01-01T00:00:00.000Z'),
    );
    expect(await repository.findOwned(uid('user'), card.id)).toBeNull();
    expect(
      (await repository.findByBlindIndex(userId, card.gateway, card.tokenBlindIndex))?.id,
    ).toBe(card.id);
    expect(
      await repository.findByBlindIndex(uid('user'), card.gateway, card.tokenBlindIndex),
    ).toBeNull();
    await expect(vault(userId, { tokenBlindIndex: card.tokenBlindIndex })).rejects.toThrow(
      'duplicate key',
    );
  });

  it('keeps one default and soft deletes only the owner card, once', async () => {
    const userId = uid('user');
    const first = await vault(userId, { isDefault: true });
    const second = await vault(userId, { isDefault: true });
    const foreign = await vault(uid('user'), { isDefault: true });

    await repository.clearDefaultExcept(userId, second.id);
    const rows = await repository.listActiveForUser(userId);
    expect(rows.filter((row) => row.isDefault).map((row) => row.id)).toEqual([second.id]);
    expect((await repository.findOwned(foreign.userId, foreign.id))?.isDefault).toBe(true);

    expect(await repository.softDelete(uid('user'), first.id)).toBe(0);
    expect(await repository.softDelete(userId, first.id)).toBe(1);
    expect(await repository.softDelete(userId, first.id)).toBe(0);
    expect(await repository.findOwned(userId, first.id)).toBeNull();
    const kept = await prisma.orm.public.PaymentMethod.where({ id: first.id }).first();
    expect(kept).toMatchObject({ status: PaymentMethodStatus.DELETED, isDefault: false });
  });
});
