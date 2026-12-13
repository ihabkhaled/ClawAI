import { HighlightSourceFetchConfigRepository } from '../repositories/highlight-source-fetch-config.repository';

const ROW = {
  id: 'singleton',
  enabled: true,
  apiTokenCipher: 'sealed',
  quality: 480,
  maxAttemptsPerJob: 3,
  maxCallsPerDay: 10,
  requestTimeoutSeconds: 60,
  updatedBy: 'admin-1',
  createdAt: new Date('2026-12-13T09:00:00.000Z'),
  updatedAt: new Date('2026-12-13T10:00:00.000Z'),
};

function fakePrisma(row: typeof ROW | null) {
  const model = {
    findUnique: vi.fn(async () => row),
    upsert: vi.fn(async () => row),
  };
  return { prisma: { highlightSourceFetchConfig: model }, model };
}

describe('HighlightSourceFetchConfigRepository', () => {
  it('finds the singleton row by its id', async () => {
    const { prisma, model } = fakePrisma(ROW);

    const found = await new HighlightSourceFetchConfigRepository(prisma as never).find();

    expect(model.findUnique).toHaveBeenCalledWith({ where: { id: 'singleton' } });
    expect(found).toMatchObject({ quality: 480, enabled: true, apiTokenCipher: 'sealed' });
  });

  it('answers null when there is no row', async () => {
    const { prisma } = fakePrisma(null);

    expect(await new HighlightSourceFetchConfigRepository(prisma as never).find()).toBeNull();
  });

  it('reads a quality the database should have refused as the default', async () => {
    const { prisma } = fakePrisma({ ...ROW, quality: 144 });

    expect((await new HighlightSourceFetchConfigRepository(prisma as never).find())?.quality).toBe(
      720,
    );
  });

  it('upserts the one row with the same values for create and update', async () => {
    const { prisma, model } = fakePrisma(ROW);
    const write = {
      enabled: true,
      apiTokenCipher: 'sealed',
      quality: 480 as const,
      maxAttemptsPerJob: 3,
      maxCallsPerDay: 10,
      requestTimeoutSeconds: 60,
      updatedBy: 'admin-1',
    };

    const saved = await new HighlightSourceFetchConfigRepository(prisma as never).save(write);

    expect(model.upsert).toHaveBeenCalledWith({
      where: { id: 'singleton' },
      create: { id: 'singleton', ...write },
      update: write,
    });
    expect(saved.quality).toBe(480);
  });
});
