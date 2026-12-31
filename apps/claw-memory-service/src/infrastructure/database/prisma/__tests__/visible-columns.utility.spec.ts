import { vi } from 'vitest';

import { prismaDouble } from './support/prisma-double.helper';
import { visibleModels, visibleTransaction } from '../visible-columns.utility';

function columns(findMany: ReturnType<typeof vi.fn>): string[] {
  const [args] = findMany.mock.calls[0] as [{ select?: object }];
  return Object.keys(args.select ?? {});
}

describe('visibleModels', () => {
  it.each(['memoryRecord', 'contextPackItem', 'workspaceObjectEmbedding'] as const)(
    'reads %s without its embedding',
    async (name) => {
      const findMany = vi.fn().mockResolvedValue([]);
      const models = visibleModels(prismaDouble({ [name]: { findMany } }).orm.public as never);
      const model = `${name.charAt(0).toUpperCase()}${name.slice(1)}` as 'MemoryRecord';

      await models[model].all();

      expect(columns(findMany)).toContain('id');
      expect(columns(findMany)).not.toContain('embedding');
    },
  );

  it('narrows the models a transaction hands out', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const double = prismaDouble({ memoryRecord: { findMany } });
    const transaction = visibleTransaction(double.transaction as never);

    await transaction(async (tx) => tx.orm.public.MemoryRecord.all());

    expect(columns(findMany)).not.toContain('embedding');
  });
});
