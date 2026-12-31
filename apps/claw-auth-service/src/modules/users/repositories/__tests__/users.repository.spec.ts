import { type Mock, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { SessionTerminationReason } from '../../../sessions/enums/session-termination-reason.enum';
import { UsersRepository } from '../users.repository';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { SortOrder, UserRole, UserStatus } from '../../../../common/enums';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

describe('UsersRepository', () => {
  let repository: UsersRepository;
  let prismaMock: {
    user: {
      create: Mock;
      findUnique: Mock;
      findMany: Mock;
      count: Mock;
      update: Mock;
      delete: Mock;
    };
    session: { updateMany: Mock; findMany: Mock };
    $transaction: Mock;
  };

  beforeEach(async () => {
    prismaMock = {
      user: {
        create: vi.fn().mockResolvedValue({ id: 'u1' }),
        findUnique: vi.fn().mockResolvedValue({ id: 'u1' }),
        findMany: vi.fn().mockResolvedValue([{ id: 'u1' }, { id: 'u2' }]),
        count: vi.fn().mockResolvedValue(2),
        update: vi.fn().mockResolvedValue({ id: 'u1' }),
        delete: vi.fn().mockResolvedValue({ id: 'u1' }),
      },
      session: {
        updateMany: vi.fn().mockResolvedValue({ count: 2 }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      $transaction: vi.fn((work: () => Promise<unknown>) => work()),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [UsersRepository, { provide: PrismaService, useValue: prismaDouble(prismaMock) }],
    }).compile();

    repository = module.get<UsersRepository>(UsersRepository);
  });

  it('create delegates to prisma', async () => {
    const data = { email: 'a@b.c', username: 'a', passwordHash: 'h', role: UserRole.OPERATOR };
    await repository.create(data as never);
    expect(prismaMock.user.create).toHaveBeenCalledWith({ data });
  });

  it('findById delegates to prisma findUnique', async () => {
    await repository.findById('u1');
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { id: 'u1' } });
  });

  it('findByEmail delegates to prisma findUnique', async () => {
    await repository.findByEmail('a@b.c');
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { email: 'a@b.c' } });
  });

  it('findByUsername delegates to prisma findUnique', async () => {
    await repository.findByUsername('admin');
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { username: 'admin' } });
  });

  describe('findAll', () => {
    it('uses default sortBy=createdAt and sortOrder=DESC when omitted', async () => {
      await repository.findAll({ skip: 0, take: 10 });
      const findManyArgsCall = prismaMock.user.findMany.mock.calls[0];
      expect(findManyArgsCall).toBeDefined();
      const findManyArgs = findManyArgsCall?.[0];
      expect(findManyArgs.orderBy).toEqual({ createdAt: SortOrder.DESC });
      expect(findManyArgs.skip).toBe(0);
      expect(findManyArgs.take).toBe(10);
    });

    it('uses custom sortBy and SortOrder.ASC when provided', async () => {
      await repository.findAll({ skip: 5, take: 5, sortBy: 'email', sortOrder: SortOrder.ASC });
      const findManyArgsCall = prismaMock.user.findMany.mock.calls[0];
      expect(findManyArgsCall).toBeDefined();
      const findManyArgs = findManyArgsCall?.[0];
      expect(findManyArgs.orderBy).toEqual({ email: SortOrder.ASC });
    });

    it('returns users + total from prisma transaction', async () => {
      const result = await repository.findAll({ skip: 0, take: 10 });
      expect(result.users).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    it('applies role / status filters via where clause', async () => {
      await repository.findAll({
        skip: 0,
        take: 10,
        filters: { role: UserRole.OPERATOR, status: UserStatus.ACTIVE },
      });
      const findManyArgsCall = prismaMock.user.findMany.mock.calls[0];
      expect(findManyArgsCall).toBeDefined();
      const findManyArgs = findManyArgsCall?.[0];
      expect(findManyArgs.where).toEqual({
        role: UserRole.OPERATOR,
        status: UserStatus.ACTIVE,
      });
    });

    it('applies search via OR clause', async () => {
      await repository.findAll({
        skip: 0,
        take: 10,
        filters: { search: 'admin' },
      });
      const findManyArgsCall = prismaMock.user.findMany.mock.calls[0];
      expect(findManyArgsCall).toBeDefined();
      const findManyArgs = findManyArgsCall?.[0];
      expect(findManyArgs.where.OR).toHaveLength(2);
      expect(findManyArgs.where.OR[0].email).toEqual({ contains: 'admin', mode: 'insensitive' });
    });

    it('reads % and _ in a search as the characters typed', async () => {
      await repository.findAll({ skip: 0, take: 10, filters: { search: '50%_a' } });
      expect(prismaMock.user.findMany.mock.calls[0]?.[0].where.OR[1].username).toEqual({
        contains: String.raw`50\%\_a`,
        mode: 'insensitive',
      });
    });

    it('builds empty where clause when no filters provided', async () => {
      await repository.findAll({ skip: 0, take: 10 });
      const findManyArgsCall = prismaMock.user.findMany.mock.calls[0];
      expect(findManyArgsCall).toBeDefined();
      const findManyArgs = findManyArgsCall?.[0];
      expect(findManyArgs.where).toBeUndefined();
    });
  });

  it('updateById delegates to prisma update', async () => {
    await repository.updateById('u1', { email: 'new@b.c' });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { email: 'new@b.c' },
    });
  });

  it('deleteById delegates to prisma delete', async () => {
    await repository.deleteById('u1');
    expect(prismaMock.user.delete).toHaveBeenCalledWith({ where: { id: 'u1' } });
  });

  it('revokeOtherSessionsReturningIds spares the session in use and returns the ids it closed', async () => {
    const revokedAt = new Date('2026-08-09T00:00:00.000Z');
    prismaMock.session.findMany.mockResolvedValue([{ id: 's-old' }, { id: 's-phone' }]);
    await expect(
      repository.revokeOtherSessionsReturningIds(
        'u1',
        'session-1',
        SessionTerminationReason.PASSWORD_CHANGED,
        revokedAt,
      ),
    ).resolves.toEqual(['s-old', 's-phone']);
    const where = { userId: 'u1', revokedAt: null, id: { not: 'session-1' } };
    expect(prismaMock.session.findMany).toHaveBeenCalledWith({ where, select: { id: true } });
    expect(prismaMock.session.updateMany).toHaveBeenCalledWith({
      where,
      data: {
        revokedAt,
        terminatedAt: revokedAt,
        terminationReason: 'PASSWORD_CHANGED',
        terminatedByUserId: null,
      },
    });
  });

  it('revokeOtherSessionsReturningIds writes nothing when no other session is open', async () => {
    prismaMock.session.updateMany.mockClear();
    prismaMock.session.findMany.mockResolvedValue([]);
    await expect(
      repository.revokeOtherSessionsReturningIds(
        'u1',
        'session-1',
        SessionTerminationReason.ACCOUNT_CHANGED,
      ),
    ).resolves.toEqual([]);
    expect(prismaMock.session.updateMany).not.toHaveBeenCalled();
  });

  it('countAll delegates to prisma count with no filters', async () => {
    await repository.countAll();
    expect(prismaMock.user.count).toHaveBeenCalledWith({});
  });

  it('countAll applies filters via where clause', async () => {
    await repository.countAll({ role: UserRole.ADMIN });
    expect(prismaMock.user.count).toHaveBeenCalledWith({ where: { role: UserRole.ADMIN } });
  });

  it('updatePreferences delegates to prisma update', async () => {
    await repository.updatePreferences('u1', { languagePreference: 'EN' as never });
    expect(prismaMock.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { languagePreference: 'EN' },
    });
  });
  describe('findActiveProfileByUsername', () => {
    const profile = (username: string) => ({
      id: username,
      username,
      firstName: null,
      lastName: null,
    });

    it('prefers the exact-case match when two accounts differ only by case', async () => {
      prismaMock.user.findMany.mockResolvedValueOnce([profile('Ann'), profile('ann')]);
      expect((await repository.findActiveProfileByUsername('ann'))?.id).toBe('ann');
    });

    it('resolves a single case-insensitive match', async () => {
      prismaMock.user.findMany.mockResolvedValueOnce([profile('Ann')]);
      expect((await repository.findActiveProfileByUsername('ann'))?.id).toBe('Ann');
    });

    it('refuses an ambiguous case-insensitive match', async () => {
      prismaMock.user.findMany.mockResolvedValueOnce([profile('Ann'), profile('ANN')]);
      expect(await repository.findActiveProfileByUsername('ann')).toBeNull();
    });
  });
});
