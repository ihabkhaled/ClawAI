import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ARTIFACT_SUMMARY_SELECT } from '../../constants/artifact-summary-select.constants';
import { PublishedArtifactsRepository } from '../published-artifacts.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const SUMMARY = Object.fromEntries(ARTIFACT_SUMMARY_SELECT.map((column) => [column, true]));

describe('PublishedArtifactsRepository', () => {
  let repository: PublishedArtifactsRepository;
  const delegate = {
    create: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    deleteMany: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        PublishedArtifactsRepository,
        {
          provide: PrismaService,
          useValue: prismaDouble({
            publishedArtifact: delegate,
            // The account lock and tombstone read every write makes (ADR-266).
            $transaction: async (task: (transaction: unknown) => unknown) =>
              task({
                publishedArtifact: delegate,
                $queryRaw: async () => [],
                deletedAccount: { count: async () => 0 },
              }),
          }),
        },
      ],
    }).compile();
    repository = moduleRef.get(PublishedArtifactsRepository);
  });

  it('creates and returns only the summary columns', async () => {
    const data = {
      publicId: 'p',
      userId: 'u',
      title: null,
      filename: 'a.txt',
      mimeType: 'text/plain',
      content: 'hi',
      sizeBytes: 2,
      sha256: 's',
    };
    await repository.create(data);
    expect(delegate.create).toHaveBeenCalledWith({ data, select: SUMMARY });
    expect(ARTIFACT_SUMMARY_SELECT).not.toContain('content');
  });

  it('finds by public id', async () => {
    await repository.findByPublicId('p');
    expect(delegate.findUnique).toHaveBeenCalledWith({ where: { publicId: 'p' } });
  });

  it('lists a user page newest first without content', async () => {
    await repository.findByUser('u', 3, 10);
    expect(delegate.findMany).toHaveBeenCalledWith({
      where: { userId: 'u' },
      select: SUMMARY,
      orderBy: { createdAt: 'desc' },
      skip: 20,
      take: 10,
    });
  });

  it('counts a user rows', async () => {
    delegate.count.mockResolvedValue(4);
    await expect(repository.countByUser('u')).resolves.toBe(4);
    expect(delegate.count).toHaveBeenCalledWith({ where: { userId: 'u' } });
  });

  it('deletes only when both id and owner match', async () => {
    delegate.deleteMany.mockResolvedValue({ count: 0 });
    await expect(repository.deleteOwned('a', 'intruder')).resolves.toBe(0);
    expect(delegate.deleteMany).toHaveBeenCalledWith({ where: { id: 'a', userId: 'intruder' } });
  });
});
