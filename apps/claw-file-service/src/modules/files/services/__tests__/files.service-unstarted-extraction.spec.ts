import { type Mock, vi } from 'vitest';
// A job that dies outside its own handler used to leave the row PENDING for ever (14 library images
// on production). The row now ends FAILED with a reason, and only while it is still unfinished.

import { FilesService } from '../files.service';
import { type FilesRepository } from '../../repositories/files.repository';
import { type FileRow } from '../../types/files.types';
import { EXTRACTION_NEVER_STARTED_MESSAGE } from '../../constants/file-processing.constants';

type Starter = { startExtraction(file: FileRow): void };

const settle = async (): Promise<void> => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

describe('FilesService.startExtraction when the job dies outside its handler', () => {
  let failIfUnfinished: Mock;
  let processFile: Mock;
  let starter: Starter;
  const file = { id: 'file-1' } as unknown as FileRow;

  beforeEach(() => {
    failIfUnfinished = vi.fn().mockResolvedValue(true);
    processFile = vi.fn();
    starter = new FilesService(
      { failIfUnfinished } as unknown as FilesRepository,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { processFile } as never,
      {} as never,
    ) as unknown as Starter;
  });

  it('ends the row FAILED with the never-started reason', async () => {
    processFile.mockRejectedValue(new Error('first status write failed'));

    starter.startExtraction(file);
    await settle();

    expect(failIfUnfinished).toHaveBeenCalledWith('file-1', EXTRACTION_NEVER_STARTED_MESSAGE);
  });

  it('writes nothing when the job finished normally', async () => {
    processFile.mockResolvedValue(undefined);

    starter.startExtraction(file);
    await settle();

    expect(failIfUnfinished).not.toHaveBeenCalled();
  });

  it('never raises when even the closing write fails', async () => {
    processFile.mockRejectedValue(new Error('boom'));
    failIfUnfinished.mockRejectedValue(new Error('database down'));

    starter.startExtraction(file);
    await settle();

    expect(failIfUnfinished).toHaveBeenCalledTimes(1);
  });
});
