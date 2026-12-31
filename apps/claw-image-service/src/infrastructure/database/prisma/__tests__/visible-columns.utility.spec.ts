import { vi } from 'vitest';

import { prismaDouble } from './support/prisma-double.helper';
import { visibleModels, visibleTransaction } from '../visible-columns.utility';

function columns(findMany: ReturnType<typeof vi.fn>): string[] {
  const [args] = findMany.mock.calls[0] as [{ select?: object }];
  return Object.keys(args.select ?? {});
}

describe('visibleModels', () => {
  it('reads an image generation without its PAYG reservation id', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const models = visibleModels(
      prismaDouble({ imageGeneration: { findMany } }).orm.public as never,
    );

    await models.ImageGeneration.all();

    expect(columns(findMany)).toContain('id');
    expect(columns(findMany)).not.toContain('paygReservationId');
  });

  it('gives the reservation id to a query that selects it', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const models = visibleModels(
      prismaDouble({ imageGeneration: { findMany } }).orm.public as never,
    );

    await models.ImageGeneration.select('id', 'paygReservationId').all();

    expect(columns(findMany)).toEqual(['id', 'paygReservationId']);
  });

  it('narrows the models a transaction hands out', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const double = prismaDouble({ imageGeneration: { findMany } });
    const transaction = visibleTransaction(double.transaction as never);

    await transaction(async (tx) => tx.orm.public.ImageGeneration.all());

    expect(columns(findMany)).not.toContain('paygReservationId');
  });
});
