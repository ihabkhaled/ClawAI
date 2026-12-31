import { type Mock, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { FileGenerationRepository } from '../file-generation.repository';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('FileGenerationRepository', () => {
  let repository: FileGenerationRepository;
  let prismaMock: {
    fileGeneration: {
      create: Mock;
      findUnique: Mock;
      findMany: Mock;
      count: Mock;
      update: Mock;
    };
    fileGenerationEvent: { create: Mock };
    fileGenerationAsset: { create: Mock };
  };

  beforeEach(async () => {
    prismaMock = {
      fileGeneration: {
        create: vi.fn().mockResolvedValue({ id: 'g1', status: 'QUEUED' }),
        findUnique: vi.fn().mockResolvedValue({ id: 'g1' }),
        findMany: vi.fn().mockResolvedValue([{ id: 'g1' }, { id: 'g2' }]),
        count: vi.fn().mockResolvedValue(5),
        update: vi.fn().mockResolvedValue({ id: 'g1', status: 'COMPLETED' }),
      },
      fileGenerationEvent: { create: vi.fn().mockResolvedValue({ id: 'e1' }) },
      fileGenerationAsset: { create: vi.fn().mockResolvedValue({ id: 'a1' }) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FileGenerationRepository,
        { provide: PrismaService, useValue: prismaDouble(prismaMock) },
      ],
    }).compile();

    repository = module.get<FileGenerationRepository>(FileGenerationRepository);
  });

  it('create persists with status=QUEUED and includes assets', async () => {
    await repository.create({
      userId: 'u1',
      prompt: 'p',
      content: 'c',
      format: 'PDF' as never,
      kind: 'VISUAL' as never,
      renderOptions: { sourceFileId: 'f1' },
      provider: 'openai',
      model: 'gpt-4',
    });
    const argsCall = prismaMock.fileGeneration.create.mock.calls[0];
    expect(argsCall).toBeDefined();
    const args = argsCall?.[0];
    expect(args.data).toMatchObject({
      status: 'QUEUED',
      kind: 'VISUAL',
      renderOptions: { sourceFileId: 'f1' },
    });
    expect(args.include.assets).toBe(true);
  });

  it('create writes the first events with the job', async () => {
    const job = { userId: 'u1', prompt: 'p', content: 'c', provider: 'x', model: 'm' };
    await repository.create({ ...job, format: 'PDF' as never, kind: 'DOCUMENT' as never }, [
      { reservationId: 'r1', pending: true },
    ]);
    expect(prismaMock.fileGeneration.create.mock.calls[0]?.[0].data.events).toEqual({
      create: [{ status: 'QUEUED', payloadJson: { reservationId: 'r1', pending: true } }],
    });
  });

  it('findById uses prisma findUnique with assets included', async () => {
    await repository.findById('g1');
    const argsCall = prismaMock.fileGeneration.findUnique.mock.calls[0];
    expect(argsCall).toBeDefined();
    const args = argsCall?.[0];
    expect(args.where.id).toBe('g1');
    expect(args.include.assets).toBe(true);
  });

  it('findByUserId paginates with desc ordering', async () => {
    await repository.findByUserId('u1', 2, 10);
    const argsCall = prismaMock.fileGeneration.findMany.mock.calls[0];
    expect(argsCall).toBeDefined();
    const args = argsCall?.[0];
    expect(args.where.userId).toBe('u1');
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(args.orderBy).toEqual({ createdAt: 'desc' });
    expect(args.select).toMatchObject({ id: true, prompt: true, assets: true });
    expect(args.select).not.toHaveProperty('content');
    expect(args.select).not.toHaveProperty('renderOptions');
  });

  it('countByUserId returns prisma count', async () => {
    const result = await repository.countByUserId('u1');
    expect(result).toBe(5);
  });

  it('finds the next job among the kinds that have room, oldest first', async () => {
    const findFirst = vi.fn().mockResolvedValue({ id: 'g1', kind: 'NICHE' });
    Object.assign(prismaMock.fileGeneration, { findFirst });

    await expect(repository.findNextQueued(['NICHE' as never])).resolves.toEqual({
      id: 'g1',
      kind: 'NICHE',
    });
    expect(findFirst.mock.calls[0]?.[0]).toMatchObject({
      where: { status: 'QUEUED', kind: { in: ['NICHE'] } },
      orderBy: { updatedAt: 'asc' },
    });
  });

  describe('queue writes', () => {
    beforeEach(() => {
      Object.assign(prismaMock.fileGeneration, {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      });
      Object.assign(prismaMock, {
        $transaction: async (work: (client: typeof prismaMock) => Promise<unknown>) =>
          work(prismaMock),
      });
    });

    const updateMany = (): Mock =>
      (prismaMock.fileGeneration as unknown as { updateMany: Mock }).updateMany;

    it('claims only a waiting job, so two instances cannot both run it', async () => {
      const startedAt = new Date();
      await expect(repository.claim('g1', startedAt)).resolves.toBe(true);
      expect(updateMany()).toHaveBeenCalledWith({
        where: { id: 'g1', status: 'QUEUED' },
        data: { status: 'STARTING', startedAt },
      });
      updateMany().mockResolvedValue({ count: 0 });
      await expect(repository.claim('g1', startedAt)).resolves.toBe(false);
    });

    it('fences a transition by the attempt and a running status', async () => {
      const startedAt = new Date();
      await repository.transitionAttempt('g1', startedAt, 'COMPLETED' as never);
      const where = updateMany().mock.calls[0]?.[0].where;
      expect(where.startedAt).toBe(startedAt);
      expect(where.status.in).not.toContain('FAILED');
    });

    it('hands back only the attempt this server holds', async () => {
      const startedAt = new Date();
      await expect(repository.releaseAttempt('g1', startedAt)).resolves.toBe(true);
      expect(updateMany().mock.calls[0]?.[0]).toMatchObject({
        where: { id: 'g1', startedAt },
        data: { status: 'QUEUED', startedAt: null },
      });
    });

    it('requeues and logs the retry in one transaction, or does neither', async () => {
      const createMany = vi.fn();
      Object.assign(prismaMock.fileGenerationEvent, { createMany });
      const events = [{ retried: true }, { reservationId: 'r1', pending: true }];

      await expect(repository.requeue('g1', ['FAILED' as never], events)).resolves.toBe(true);
      expect(createMany).toHaveBeenCalledWith({
        data: events.map((payloadJson) => ({ generationId: 'g1', status: 'QUEUED', payloadJson })),
      });
      updateMany().mockResolvedValue({ count: 0 });
      await expect(repository.requeue('g1', ['FAILED' as never], events)).resolves.toBe(false);
      expect(createMany).toHaveBeenCalledTimes(1);
    });

    it('requeue clears the old error', async () => {
      await repository.requeue('g1', ['FAILED' as never]);
      expect(updateMany().mock.calls[0]?.[0].data).toMatchObject({
        status: 'QUEUED',
        errorCode: null,
        errorMessage: null,
        errorParams: null,
        lossNotes: [],
        resultInfo: null,
      });
    });
  });

  it('createEvent persists via fileGenerationEvent.create', async () => {
    await repository.createEvent({ generationId: 'g1', status: 'COMPLETED' as never });
    expect(prismaMock.fileGenerationEvent.create).toHaveBeenCalledWith({
      data: { generationId: 'g1', status: 'COMPLETED' },
    });
  });

  it('createAsset persists via fileGenerationAsset.create', async () => {
    await repository.createAsset({
      generationId: 'g1',
      storageKey: 'sk',
      url: 'u',
      downloadUrl: 'd',
      mimeType: 'application/pdf',
      sizeBytes: 1024,
    });
    expect(prismaMock.fileGenerationAsset.create).toHaveBeenCalled();
  });
});
