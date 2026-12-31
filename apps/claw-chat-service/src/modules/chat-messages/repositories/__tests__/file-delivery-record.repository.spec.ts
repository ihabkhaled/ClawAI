import { type Mock, vi } from 'vitest';
import { FileDeliveryRecordRepository } from '../file-delivery-record.repository';
import { FileDeliveryMode } from '../../../../common/enums/file-delivery-mode.enum';
import { type FileDeliveryRecordInput } from '../../types/file-delivery-record.types';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

type PrismaMock = {
  fileDeliveryRecord: {
    createMany: Mock;
    findMany: Mock;
    deleteMany: Mock;
  };
};

const buildPrismaMock = (): PrismaMock => ({
  fileDeliveryRecord: {
    createMany: vi.fn().mockResolvedValue({ count: 0 }),
    findMany: vi.fn().mockResolvedValue([]),
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
  },
});

const buildRecord = (
  overrides: Partial<FileDeliveryRecordInput> = {},
): FileDeliveryRecordInput => ({
  messageId: 'msg-1',
  threadId: 'thread-1',
  userId: 'user-1',
  fileId: 'file-1',
  filename: 'test.png',
  mimeType: 'image/png',
  provider: 'OPENAI',
  model: 'gpt-4o',
  mode: FileDeliveryMode.NATIVE_IMAGE,
  supportsVision: true,
  ...overrides,
});

describe('FileDeliveryRecordRepository', () => {
  let prisma: PrismaMock;
  let repository: FileDeliveryRecordRepository;

  beforeEach(() => {
    prisma = buildPrismaMock();
    repository = new FileDeliveryRecordRepository(prismaDouble(prisma));
  });

  describe('createMany', () => {
    it('passes records[] to prisma.fileDeliveryRecord.createMany with skipDuplicates: true', async () => {
      const records = [
        buildRecord(),
        buildRecord({
          fileId: 'file-2',
          filename: 'doc.pdf',
          mode: FileDeliveryMode.EXTRACTED_TEXT,
        }),
      ];
      await repository.createMany(records);

      expect(prisma.fileDeliveryRecord.createMany).toHaveBeenCalledTimes(1);
      expect(prisma.fileDeliveryRecord.createMany).toHaveBeenCalledWith({
        data: records,
        skipDuplicates: true,
      });
    });

    it('does NOT call prisma when the input array is empty', async () => {
      await repository.createMany([]);
      expect(prisma.fileDeliveryRecord.createMany).not.toHaveBeenCalled();
    });

    it('propagates prisma errors so the service can log and rethrow', async () => {
      prisma.fileDeliveryRecord.createMany.mockRejectedValueOnce(new Error('db down'));
      await expect(repository.createMany([buildRecord()])).rejects.toThrow('db down');
    });
  });

  describe('findByMessageId', () => {
    it('queries prisma with where { messageId } and orders by createdAt asc', async () => {
      const rows = [{ id: 'r-1' }];
      prisma.fileDeliveryRecord.findMany.mockResolvedValueOnce(rows);

      const result = await repository.findByMessageId('msg-42');

      expect(prisma.fileDeliveryRecord.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.fileDeliveryRecord.findMany).toHaveBeenCalledWith({
        where: { messageId: 'msg-42' },
        orderBy: { createdAt: 'asc' },
      });
      expect(result).toHaveLength(1);
      expect(result[0]).toBe(rows[0]);
    });
  });

  describe('deleteByMessageId', () => {
    it('calls prisma.fileDeliveryRecord.deleteMany with where { messageId }', async () => {
      await repository.deleteByMessageId('msg-7');

      expect(prisma.fileDeliveryRecord.deleteMany).toHaveBeenCalledTimes(1);
      expect(prisma.fileDeliveryRecord.deleteMany).toHaveBeenCalledWith({
        where: { messageId: 'msg-7' },
      });
    });
  });
});
