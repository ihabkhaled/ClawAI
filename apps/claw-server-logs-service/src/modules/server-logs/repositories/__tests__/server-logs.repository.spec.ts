import { type Mock, type Mocked, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ServerLogsRepository } from '../server-logs.repository';
import { ServerLog } from '../../schemas/server-log.schema';
import { SortOrder } from '../../../../common/enums/sort-order.enum';

describe('ServerLogsRepository', () => {
  let repository: ServerLogsRepository;
  let modelMock: Mocked<{
    find: Mock;
    countDocuments: Mock;
    distinct: Mock;
    aggregate: Mock;
    insertMany: Mock;
  }>;

  const buildQueryChain = (): {
    sort: Mock;
    skip: Mock;
    limit: Mock;
    exec: Mock;
  } => ({
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([{ _id: '1' }]),
  });

  beforeEach(async () => {
    const queryChain = buildQueryChain();
    const docMock = { save: vi.fn().mockResolvedValue({ _id: 'saved' }) };
    function modelFactory(): typeof docMock {
      return docMock;
    }
    Object.assign(modelFactory, {
      find: vi.fn().mockReturnValue(queryChain),
      countDocuments: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(42) }),
      distinct: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(['a', 'b']) }),
      aggregate: vi.fn().mockResolvedValue([{ _id: 'info', count: 10 }]),
      insertMany: vi.fn().mockResolvedValue([{}, {}, {}]),
    });
    modelMock = modelFactory as never;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ServerLogsRepository,
        { provide: getModelToken(ServerLog.name), useValue: modelMock },
      ],
    }).compile();

    repository = module.get<ServerLogsRepository>(ServerLogsRepository);
  });

  describe('create / createMany', () => {
    it('saves single log via mongoose model', async () => {
      const result = await repository.create({
        level: 'info',
        message: 'x',
        serviceName: 's1',
      });
      expect(result).toEqual({ _id: 'saved' });
    });

    it('createMany returns insertMany result length', async () => {
      const result = await repository.createMany([
        { level: 'info', message: 'a', serviceName: 's1' },
      ]);
      expect(result).toBe(3);
      expect(modelMock.insertMany).toHaveBeenCalledWith(
        [{ level: 'info', message: 'a', serviceName: 's1' }],
        { ordered: false },
      );
    });
  });

  describe('findAll', () => {
    it('uses default page=1 limit=20 and DESC sort when sortOrder is omitted', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({});
      expect(queryChain.skip).toHaveBeenCalledWith(0);
      expect(queryChain.limit).toHaveBeenCalledWith(20);
      expect(queryChain.sort).toHaveBeenCalledWith({ createdAt: -1 });
    });

    it('uses ASC sort when sortOrder is SortOrder.ASC', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ sortOrder: SortOrder.ASC });
      expect(queryChain.sort).toHaveBeenCalledWith({ createdAt: 1 });
    });

    it('respects custom sortBy', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ sortBy: 'latencyMs' });
      expect(queryChain.sort).toHaveBeenCalledWith({ latencyMs: -1 });
    });
  });

  describe('countAll', () => {
    it('returns model count', async () => {
      const result = await repository.countAll({});
      expect(result).toBe(42);
    });
  });

  describe('buildQuery (via findAll)', () => {
    it('applies simple equality filters', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({
        serviceName: 'auth',
        module: 'login',
        controller: 'AuthController',
        service: 'AuthService',
        manager: 'AuthManager',
        action: 'login',
        method: 'POST',
        statusCode: 200,
        requestId: 'req-1',
        traceId: 'tr-1',
        userId: 'u1',
        threadId: 't1',
        messageId: 'm1',
        connectorId: 'c1',
        provider: 'openai',
        modelName: 'gpt-4',
        errorCode: 'E1',
      });
      const calledQuery = modelMock.find.mock.calls[0]?.[0];
      expect(calledQuery).toMatchObject({
        serviceName: 'auth',
        module: 'login',
        statusCode: 200,
        method: 'POST',
        provider: 'openai',
      });
    });

    it('applies case-insensitive level filter via $regex', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ level: 'WARN' });
      const q = modelMock.find.mock.calls[0]?.[0];
      expect(q.level).toEqual({ $regex: '^WARN$', $options: 'i' });
    });

    it('applies route as case-insensitive substring regex', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ route: '/api/auth' });
      const q = modelMock.find.mock.calls[0]?.[0];
      expect(q.route).toEqual({ $regex: '/api/auth', $options: 'i' });
    });

    it('applies statusCode range filters with $gte/$lte', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ statusCodeMin: 400, statusCodeMax: 499 });
      const q = modelMock.find.mock.calls[0]?.[0];
      expect(q.statusCode.$gte).toBe(400);
      expect(q.statusCode.$lte).toBe(499);
    });

    it('applies latency range filters with $gte/$lte', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ latencyMin: 100, latencyMax: 500 });
      const q = modelMock.find.mock.calls[0]?.[0];
      expect(q.latencyMs.$gte).toBe(100);
      expect(q.latencyMs.$lte).toBe(500);
    });

    it('applies date range filters', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ startDate: '2026-01-01', endDate: '2026-12-31' });
      const q = modelMock.find.mock.calls[0]?.[0];
      expect(q.createdAt.$gte).toBeInstanceOf(Date);
      expect(q.createdAt.$lte).toBeInstanceOf(Date);
    });

    it('applies $text search and message regex', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ search: 'oauth', messageContains: 'failed' });
      const q = modelMock.find.mock.calls[0]?.[0];
      expect(q.$text).toEqual({ $search: 'oauth' });
      expect(q.message).toEqual({ $regex: 'failed', $options: 'i' });
    });
  });

  describe('aggregations', () => {
    it.each([
      ['aggregateByLevel'],
      ['aggregateByService'],
      ['aggregateByAction'],
      ['aggregateByMethod'],
      ['aggregateByStatusCode'],
      ['aggregateByModule'],
    ])('%s returns model.aggregate result', async (method) => {
      const result = await (repository as never as Record<string, () => Promise<unknown>>)[
        method
      ]?.();
      expect(result).toEqual([{ _id: 'info', count: 10 }]);
    });
  });

  describe('getDistinctValues', () => {
    it('caps results at 200', async () => {
      modelMock.distinct.mockReturnValue({
        exec: vi.fn().mockResolvedValue(Array.from({ length: 250 }, (_, i) => `v${String(i)}`)),
      });
      const result = await repository.getDistinctValues('serviceName', {});
      expect(result.values).toHaveLength(200);
      expect(result.field).toBe('serviceName');
    });
  });

  describe('getErrorCount', () => {
    it('forces level filter to "error"', async () => {
      await repository.getErrorCount({ level: 'info' });
      const q = modelMock.countDocuments.mock.calls[0]?.[0];
      expect(q.level).toBe('error');
    });
  });

  describe('getAvgLatency', () => {
    it('returns rounded average from aggregate', async () => {
      modelMock.aggregate.mockResolvedValue([{ avgLatency: 42.6 }]);
      const result = await repository.getAvgLatency({});
      expect(result).toBe(43);
    });

    it('returns 0 when no data', async () => {
      modelMock.aggregate.mockResolvedValue([]);
      const result = await repository.getAvgLatency({});
      expect(result).toBe(0);
    });
  });

  describe('findWindow (fair share per service)', () => {
    const at = (second: number): Date => new Date(Date.UTC(2026, 11, 29, 10, 0, second));
    const rowFor = (serviceName: string, second: number) => ({
      at: at(second),
      serviceName,
      level: 'INFO',
      message: 'x',
    });
    // Behaves like Mongo: honours $match.serviceName ($eq or $in) and the $limit.
    const honourAggregate = (docs: ReturnType<typeof rowFor>[]): Mock =>
      vi
        .fn()
        .mockImplementation(
          (pipeline: { $match?: { serviceName?: unknown }; $limit?: number }[]) => {
            const match = pipeline.find((stage) => '$match' in stage)?.$match?.serviceName;
            let services: string[] | undefined;
            if (typeof match === 'string') {
              services = [match];
            } else if (typeof match === 'object' && match !== null && '$in' in match) {
              services = (match as { $in: string[] }).$in;
            }
            const limit = pipeline.find((stage) => '$limit' in stage)?.$limit;
            const picked =
              services === undefined ? docs : docs.filter((d) => services.includes(d.serviceName));
            const rows = limit === undefined ? picked : picked.slice(0, limit);
            return { option: vi.fn().mockResolvedValue(rows) };
          },
        );
    /** Answers each service with its own rows, in the order the repository asks. */
    const servePerService = (byService: Record<string, ReturnType<typeof rowFor>[]>): Mock =>
      modelMock.aggregate.mockImplementation(
        (pipeline: { $match?: { serviceName?: unknown } }[]) => {
          const service = String(pipeline[0]?.$match?.serviceName);
          return { option: vi.fn().mockResolvedValue(byService[service] ?? []) };
        },
      );

    it('keeps a quiet service line when 300 nginx lines came first', async () => {
      modelMock.aggregate
        .mockImplementationOnce(
          honourAggregate(Array.from({ length: 300 }, (_, i) => rowFor('nginx', i % 60))),
        )
        .mockImplementationOnce(honourAggregate([rowFor('auth-service', 59)]));
      const result = await repository.findWindow({
        from: at(0),
        to: at(120),
        services: ['nginx', 'auth-service'],
      });
      expect(result).toHaveLength(201);
      expect(result.some((r) => r.serviceName === 'auth-service')).toBe(true);
      const first200 = result.slice(0, 200).map((r) => r.at.getTime());
      expect(first200).toEqual([...first200].sort((a, b) => a - b));
    });

    it('returns every row and no extra when under the cap', async () => {
      servePerService({
        'auth-service': [rowFor('auth-service', 1), rowFor('auth-service', 2)],
        nginx: [rowFor('nginx', 3)],
      });
      const result = await repository.findWindow({
        from: at(0),
        to: at(120),
        services: ['auth-service', 'nginx'],
      });
      expect(result).toHaveLength(3);
    });

    it('returns interleaved services oldest first when under the cap', async () => {
      servePerService({
        nginx: [rowFor('nginx', 1), rowFor('nginx', 5), rowFor('nginx', 9)],
        'auth-service': [rowFor('auth-service', 3), rowFor('auth-service', 7)],
      });
      const result = await repository.findWindow({
        from: at(0),
        to: at(120),
        services: ['nginx', 'auth-service'],
      });
      expect(result.map((r) => r.at.getTime())).toEqual([
        at(1).getTime(),
        at(3).getTime(),
        at(5).getTime(),
        at(7).getTime(),
        at(9).getTime(),
      ]);
    });

    it('keeps an extra row when the cap is hit mid-round', async () => {
      servePerService({
        nginx: Array.from({ length: 199 }, (_, i) => rowFor('nginx', i % 60)),
        'auth-service': [rowFor('auth-service', 100), rowFor('auth-service', 101)],
      });
      const result = await repository.findWindow({
        from: at(0),
        to: at(200),
        services: ['nginx', 'auth-service'],
      });
      expect(result).toHaveLength(201);
      const first200 = result.slice(0, 200).map((r) => r.at.getTime());
      expect(first200).toEqual([...first200].sort((a, b) => a - b));
    });

    it('takes one service 200 rows and keeps an auth row as the extra', async () => {
      // Both auth rows are picked in the first two rounds, so nginx fills 198 of the 200
      // slots and nginx[198] is the first row left unpicked, appended as the extra one.
      const nginx = Array.from({ length: 201 }, (_, i) => rowFor('nginx', 7 + (i % 60)));
      servePerService({
        nginx,
        'auth-service': [rowFor('auth-service', 5), rowFor('auth-service', 9)],
      });
      const result = await repository.findWindow({
        from: at(0),
        to: at(120),
        services: ['nginx', 'auth-service'],
      });
      expect(result).toHaveLength(201);
      expect(result[200]).toBe(nginx[198]);
      const first200 = result.slice(0, 200).map((r) => r.at.getTime());
      expect(first200).toEqual([...first200].sort((a, b) => a - b));
    });
  });

  describe('getTimeSeries', () => {
    it('runs aggregate with the configured intervalMs', async () => {
      modelMock.aggregate.mockResolvedValue([{ timestamp: '2026-01-01T00:00:00Z', count: 5 }]);
      const result = await repository.getTimeSeries({}, 5);
      expect(modelMock.aggregate).toHaveBeenCalled();
      expect(result).toEqual([{ timestamp: '2026-01-01T00:00:00Z', count: 5 }]);
    });
  });
});
