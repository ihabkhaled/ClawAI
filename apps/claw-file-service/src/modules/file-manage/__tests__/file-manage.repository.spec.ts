import { describe, expect, it, vi } from 'vitest';

import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { FileManageRepository } from '../repositories/file-manage.repository';
import { cleanFileQuery } from '../utilities/file-manage-query.utility';

/** The condition as the test double records it. */
type Where = {
  filename?: { contains?: string; mode?: string };
  AND?: Where | Where[];
  OR?: Where[];
  [column: string]: unknown;
};

/** Reads the `filename`, `AND` and `OR` parts of a filter the way Postgres does; other columns pass. */
function nameMatches(where: Where, name: string): boolean {
  const { filename, AND, OR } = where;
  const list = (part: unknown): Where[] => (Array.isArray(part) ? part : [part]) as Where[];
  if (AND !== undefined && !list(AND).every((part) => nameMatches(part, name))) return false;
  if (OR !== undefined && !list(OR).some((part) => nameMatches(part, name))) return false;
  if (typeof filename !== 'object') return true;
  const wanted = String(filename.contains ?? '');
  return filename.mode === 'insensitive'
    ? name.toLowerCase().includes(wanted.toLowerCase())
    : name.includes(wanted);
}

async function filterFor(query: string): Promise<Where> {
  const findMany = vi.fn(async () => []);
  const repository = new FileManageRepository(prismaDouble({ file: { findMany } }));
  await repository.search({ userId: 'u1', query }, 10);
  const [call] = findMany.mock.calls as unknown as Array<[{ where: Where }]>;
  return call?.[0].where ?? {};
}

describe('FileManageRepository.search name filter', () => {
  it.each([
    'Screenshot 2026-12-22 at 3.04.05\u202FPM.png',
    'budget  final.xlsx',
    'گزارش\u200Cها.pdf',
    'क्\u200Dष.txt',
    'report\u200F.pdf',
    'Résumé.docx'.normalize('NFD'),
    '👨\u200D👩\u200D👧.png',
  ])('lets the stored name %j through for its own typed name', async (stored) => {
    expect(nameMatches(await filterFor(cleanFileQuery(stored)), stored)).toBe(true);
  });

  it('finds a Persian name typed without the joiner', async () => {
    expect(nameMatches(await filterFor('گزارشها'), 'گزارش\u200Cها.pdf')).toBe(true);
  });

  it('still leaves other names in the database', async () => {
    expect(nameMatches(await filterFor('budget final'), 'holiday.png')).toBe(false);
    expect(nameMatches(await filterFor('budget final'), 'budget old.xlsx')).toBe(false);
  });

  it('keeps the owner and the live-file rule beside the name filter', async () => {
    const where = await filterFor('pdf');
    expect(where).toMatchObject({ userId: 'u1', purpose: 'LIBRARY', parentFileId: null });
    expect(where.OR).toEqual([
      { retentionExpiresAt: null },
      { retentionExpiresAt: { gt: expect.any(Date) } },
    ]);
  });
});
