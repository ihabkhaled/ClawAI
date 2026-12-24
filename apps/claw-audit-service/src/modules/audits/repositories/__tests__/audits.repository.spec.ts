import { type Mock, type Mocked, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { AuditsRepository } from '../audits.repository';
import { AuditLog } from '../../schemas/audit-log.schema';
import { AuditsService } from '../../services/audits.service';

describe('AuditsRepository', () => {
  let repository: AuditsRepository;
  let modelMock: Mocked<{
    find: Mock;
    countDocuments: Mock;
    aggregate: Mock;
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
    exec: vi.fn().mockResolvedValue([{ _id: 'a1' }]),
  });

  beforeEach(async () => {
    const queryChain = buildQueryChain();
    const docMock = { save: vi.fn().mockResolvedValue({ _id: 'audit-1' }) };
    function modelFactory(): typeof docMock {
      return docMock;
    }
    Object.assign(modelFactory, {
      find: vi.fn().mockReturnValue(queryChain),
      countDocuments: vi.fn().mockReturnValue({ exec: vi.fn().mockResolvedValue(7) }),
      aggregate: vi.fn().mockResolvedValue([{ _id: 'create', count: 5 }]),
    });
    modelMock = modelFactory as never;

    const module: TestingModule = await Test.createTestingModule({
      providers: [AuditsRepository, { provide: getModelToken(AuditLog.name), useValue: modelMock }],
    }).compile();

    repository = module.get<AuditsRepository>(AuditsRepository);
  });

  it('createAuditLog persists via mongoose', async () => {
    const result = await repository.createAuditLog({
      action: 'login',
      entityType: 'User',
      entityId: 'u1',
      severity: 'INFO',
    } as never);
    expect(result).toEqual({ _id: 'audit-1' });
  });

  describe('a row with its own id', () => {
    const id = 'a'.repeat(24);
    const input = { userId: 'u1', action: 'EXPORT' };
    const serviceOver = (save: Mock): { service: AuditsService; model: Mock } => {
      const model = vi.fn(function modelDocument() {
        return { save };
      });
      return { service: new AuditsService(new AuditsRepository(model as never)), model };
    };

    it('is stored under that id', async () => {
      const { service, model } = serviceOver(vi.fn().mockResolvedValue({}));

      await service.createAuditLogOnce(id, input);

      const [document] = model.mock.calls[0] as [{ _id: unknown }];
      expect(String(document._id)).toBe(id);
      expect(document).toMatchObject(input);
    });

    it('is left alone when it is already there', async () => {
      const { service } = serviceOver(vi.fn().mockRejectedValue({ code: 11_000 }));

      await expect(service.createAuditLogOnce(id, input)).resolves.toBeUndefined();
    });

    it('passes any other failure on', async () => {
      const { service } = serviceOver(vi.fn().mockRejectedValue(new Error('db down')));

      await expect(service.createAuditLogOnce(id, input)).rejects.toThrow('db down');
    });
  });

  describe('findAll / buildAuditQuery', () => {
    it('uses default page=1 limit=20 when omitted', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({});
      expect(queryChain.skip).toHaveBeenCalledWith(0);
      expect(queryChain.limit).toHaveBeenCalledWith(20);
      expect(queryChain.sort).toHaveBeenCalledWith({ createdAt: -1 });
    });

    it('skips correctly for page=2 limit=10', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ page: 2, limit: 10 });
      expect(queryChain.skip).toHaveBeenCalledWith(10);
      expect(queryChain.limit).toHaveBeenCalledWith(10);
    });

    it('applies userId / action / entityType / severity filters', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({
        userId: 'u1',
        action: 'login',
        entityType: 'User',
        severity: 'INFO',
      });
      const q = modelMock.find.mock.calls[0]?.[0];
      expect(q.userId).toBe('u1');
      expect(q.action).toBe('login');
      expect(q.entityType).toBe('User');
      expect(q.severity).toBe('INFO');
    });

    it('applies date range filters', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ startDate: '2026-01-01', endDate: '2026-12-31' });
      const q = modelMock.find.mock.calls[0]?.[0];
      expect(q.createdAt.$gte).toBeInstanceOf(Date);
      expect(q.createdAt.$lte).toBeInstanceOf(Date);
    });

    it('applies $or search across action / entityType / entityId / userId', async () => {
      const queryChain = buildQueryChain();
      modelMock.find.mockReturnValue(queryChain);
      await repository.findAll({ search: 'login' });
      const q = modelMock.find.mock.calls[0]?.[0];
      expect(q.$or).toHaveLength(4);
      expect(q.$or[0]).toEqual({ action: { $regex: 'login', $options: 'i' } });
    });
  });

  describe('countAll', () => {
    it('returns count from mongoose', async () => {
      const result = await repository.countAll({});
      expect(result).toBe(7);
    });
  });

  describe('aggregations', () => {
    it('aggregateByAction returns model.aggregate result', async () => {
      const result = await repository.aggregateByAction();
      expect(result).toEqual([{ _id: 'create', count: 5 }]);
    });

    it('aggregateBySeverity returns model.aggregate result', async () => {
      const result = await repository.aggregateBySeverity();
      expect(result).toEqual([{ _id: 'create', count: 5 }]);
    });
  });
});
