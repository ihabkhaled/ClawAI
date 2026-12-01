import { type Mock, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { FilesInternalController } from '../files-internal.controller';
import { FileChunksRepository } from '../../repositories/file-chunks.repository';
import { FilesRepository } from '../../repositories/files.repository';
import { FilesService } from '../../services/files.service';
import { VideoFramesService } from '../../services/video-frames.service';
import { TranscriptionChunkService } from '../../services/transcription-chunk.service';

describe('FilesInternalController', () => {
  let controller: FilesInternalController;
  let chunksMock: { findByFileId: Mock };
  let filesRepoMock: { findById: Mock };
  let chunkServiceMock: { transcribeChunk: Mock };
  let serviceMock: {
    downloadFilePublic: Mock;
    sendFileContent: Mock;
    storeImage: Mock;
    deleteFile: Mock;
  };

  beforeEach(async () => {
    chunksMock = { findByFileId: vi.fn() };
    filesRepoMock = { findById: vi.fn() };
    chunkServiceMock = { transcribeChunk: vi.fn() };
    serviceMock = {
      downloadFilePublic: vi.fn(),
      sendFileContent: vi.fn(),
      storeImage: vi.fn(),
      deleteFile: vi.fn(),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FilesInternalController],
      providers: [
        { provide: FileChunksRepository, useValue: chunksMock },
        { provide: FilesRepository, useValue: filesRepoMock },
        { provide: FilesService, useValue: serviceMock },
        { provide: VideoFramesService, useValue: { getFrames: vi.fn() } },
        { provide: TranscriptionChunkService, useValue: chunkServiceMock },
      ],
    }).compile();
    controller = module.get<FilesInternalController>(FilesInternalController);
  });

  // file-generation expires generated files after an hour through this; the
  // owner check stays in FilesService.deleteFile, so a service can only
  // delete a file for the user it names.
  it('deleteInternal deletes as the named owner', async () => {
    serviceMock.deleteFile.mockResolvedValue({ id: 'f1' });
    await expect(
      controller.deleteInternal('f1', { userId: 'u1' } as never),
    ).resolves.toBeUndefined();
    expect(serviceMock.deleteFile).toHaveBeenCalledWith('f1', 'u1');
  });

  it("deleteInternal surfaces the service's ownership refusal", async () => {
    serviceMock.deleteFile.mockRejectedValue(new Error('Forbidden'));
    await expect(controller.deleteInternal('f1', { userId: 'u2' } as never)).rejects.toThrow(
      'Forbidden',
    );
  });

  // ADR-221: the platform-paid Live Intelligence chunk route is a thin pass-through.
  it('transcribeChunk delegates the validated body to TranscriptionChunkService', async () => {
    const body = { contentBase64: 'UklGRg==', mimeType: 'audio/wav', requestId: 'live:r:1' };
    const result = { text: 'hi', noSpeech: false };
    chunkServiceMock.transcribeChunk.mockResolvedValue(result);
    const response = { on: vi.fn(), writableFinished: false, destroyed: false };
    await expect(controller.transcribeChunk(body, '20000', response as never)).resolves.toBe(
      result,
    );
    expect(chunkServiceMock.transcribeChunk).toHaveBeenCalledWith(body, {
      timeoutMs: 20_000,
      hasLeft: expect.any(Function),
      onUndelivered: expect.any(Function),
    });
  });

  it('getChunks delegates to FileChunksRepository.findByFileId', async () => {
    chunksMock.findByFileId.mockResolvedValue([{ id: 'c1' }]);
    const result = await controller.getChunks('f1');
    expect(chunksMock.findByFileId).toHaveBeenCalledWith('f1');
    expect(result).toEqual([{ id: 'c1' }]);
  });

  it('getContent delegates ownership enforcement and the answer to FilesService', async () => {
    const res = {} as never;
    await controller.getContent('f1', { userId: 'user-1' }, res);

    expect(serviceMock.sendFileContent).toHaveBeenCalledWith(
      'f1',
      'user-1',
      { includeContent: true },
      res,
    );
    expect(filesRepoMock.findById).not.toHaveBeenCalled();
  });

  it('getContent leaves the bytes out when the caller asks for text only', async () => {
    const res = {} as never;
    await controller.getContent('f1', { userId: 'user-1', includeContent: 'false' }, res);

    expect(serviceMock.sendFileContent).toHaveBeenCalledWith(
      'f1',
      'user-1',
      { includeContent: false },
      res,
    );
  });

  it('download delegates to FilesService.downloadFilePublic', async () => {
    const res = {} as never;
    await controller.download('f1', res);
    expect(serviceMock.downloadFilePublic).toHaveBeenCalledWith('f1', res);
  });

  it('storeImage delegates to FilesService.storeImage', async () => {
    serviceMock.storeImage.mockResolvedValue({ fileId: 'f1' });
    const body = { userId: 'u1', filename: 'a.png', mimeType: 'image/png', base64Data: 'AAAA' };
    const result = await controller.storeImage(body);
    expect(serviceMock.storeImage).toHaveBeenCalledWith(body);
    expect(result).toEqual({ fileId: 'f1' });
  });
});
