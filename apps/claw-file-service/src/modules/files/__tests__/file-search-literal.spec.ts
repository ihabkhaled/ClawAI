import { describe, expect, it, vi } from 'vitest';

import { type PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { listFilesQuerySchema } from '../dto/list-files-query.dto';
import { FilesRepository } from '../repositories/files.repository';

const NUL = String.fromCharCode(0);

describe('file name search', () => {
  it('drops a NUL byte, which PostgreSQL refuses with a 500', () => {
    expect(listFilesQuerySchema.parse({ search: `re${NUL}port` }).search).toBe('report');
    expect(listFilesQuerySchema.parse({ search: NUL }).search).toBe('');
    expect(listFilesQuerySchema.safeParse({ search: 'a'.repeat(256) }).success).toBe(false);
  });

  it('reads % and _ as the characters typed', async () => {
    const count = vi.fn().mockResolvedValue(0);
    const repository = new FilesRepository({ file: { count } } as unknown as PrismaService);

    await repository.countAll({ userId: 'u', search: '50%_x' });

    expect(count.mock.calls[0]?.[0].where.filename).toEqual({
      contains: String.raw`50\%\_x`,
      mode: 'insensitive',
    });
  });
});
