import { afterEach, describe, expect, it, vi } from 'vitest';

import { EntityNotFoundException } from '../../../../common/errors';
import { extractCellsFromXlsx } from '../../../../common/utilities/ooxml-parser.utility';
import { MIME_TYPE_XLSX } from '../../constants/file-processing.constants';
import { FilesService } from '../files.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn(() => ({ FILE_STORAGE_PATH: '/storage' })) },
}));
vi.mock('../../../../common/utilities/ooxml-parser.utility', async (original) => ({
  ...(await original<object>()),
  extractCellsFromXlsx: vi.fn(async () => ({ sheets: [], cut: false })),
}));

const stored = {
  id: 'file-1',
  userId: 'owner-1',
  mimeType: MIME_TYPE_XLSX,
  sizeBytes: 100,
  storagePath: '/storage/a.xlsx',
};

const cellsOf = (row: object | null, userId = 'owner-1'): Promise<unknown> => {
  const service = Object.create(FilesService.prototype) as FilesService;
  Object.assign(service, {
    logger: { debug: vi.fn() },
    filesRepository: { findById: vi.fn(async () => row) },
  });
  return service.getWorkbookCells('file-1', userId);
};

describe('FilesService.getWorkbookCells', () => {
  afterEach(() => vi.mocked(extractCellsFromXlsx).mockClear());

  it('reads the stored file of its owner', async () => {
    expect(await cellsOf(stored)).toEqual({ sheets: [], cut: false });
    expect(vi.mocked(extractCellsFromXlsx).mock.calls[0]?.[0]).toBe('/storage/a.xlsx');
  });

  it("answers not found for a stranger's file, another type and no file, and opens nothing", async () => {
    await expect(cellsOf(stored, 'other')).rejects.toThrow(EntityNotFoundException);
    await expect(cellsOf({ ...stored, mimeType: 'text/csv' })).rejects.toThrow(
      EntityNotFoundException,
    );
    await expect(cellsOf(null)).rejects.toThrow(EntityNotFoundException);
    await expect(cellsOf({ ...stored, storagePath: '/etc/passwd' })).rejects.toThrow();
    expect(extractCellsFromXlsx).not.toHaveBeenCalled();
  });
});
